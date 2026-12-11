package fr.creaturenoire.adeux;

import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.appwidget.AppWidgetProviderInfo;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
import android.os.Handler;
import android.os.Build;
import android.os.Looper;
import android.os.PersistableBundle;
import android.util.SparseArray;
import android.graphics.Typeface;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.style.BackgroundColorSpan;
import android.text.style.ForegroundColorSpan;
import android.text.style.StyleSpan;
import android.view.View;
import android.widget.RemoteViews;

import java.time.Instant;
import java.time.LocalDate;
import java.time.DateTimeException;
import java.time.ZoneId;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Home screen ledger. Each widget keeps its own draft and stable submission identity. */
public final class QuickWidget extends AppWidgetProvider {
    private static final String ACTION = "fr.creaturenoire.adeux.QUICK_ENTRY";
    private static final String EDITING = "editing", QUEUED = "queued", FAILED = "failed";
    private static final int[] DIGIT_IDS = {
            R.id.widget_key_0, R.id.widget_key_1, R.id.widget_key_2, R.id.widget_key_3,
            R.id.widget_key_4, R.id.widget_key_5, R.id.widget_key_6, R.id.widget_key_7,
            R.id.widget_key_8, R.id.widget_key_9
    };
    private static final int LIGHT = Color.rgb(247, 241, 224);
    private static final int DARK = Color.rgb(24, 60, 49);
    private static final int ALERT = Color.rgb(244, 186, 163);

    private static SharedPreferences draft(Context context, int id) {
        return context.getSharedPreferences("widget_" + id, Context.MODE_PRIVATE);
    }

    static boolean canEditReason(Context context, int id) {
        if (!isOurWidget(context, id)) return false;
        SharedPreferences p = draft(context, id);
        return EDITING.equals(p.getString("state", EDITING)) && !p.contains("operation");
    }

    static String draftReason(Context context, int id) {
        return draft(context, id).getString("reason", "");
    }

    static String draftComment(Context context, int id) {
        return draft(context, id).getString("comment", "");
    }

    static boolean saveReason(Context context, int id, String reason, String comment) {
        // The widget may have been submitted or removed while its dialog was open.
        if (!canEditReason(context, id)) return false;
        String label = WidgetReason.required(reason);
        String note = WidgetReason.comment(comment);
        if (!draft(context, id).edit().putString("reason", label).putString("comment", note).commit()) return false;
        render(context, id);
        return true;
    }

    private static WidgetDate dateDraft(SharedPreferences p) {
        LocalDate initial = LocalDate.now();
        if (p.contains("operation") && !p.contains("dateDay")) {
            // A queued operation from an older app version already owns its timestamp.
            initial = Instant.ofEpochMilli(p.getLong("timestamp", System.currentTimeMillis()))
                    .atZone(ZoneId.systemDefault()).toLocalDate();
        }
        WidgetDate fallback = WidgetDate.from(initial);
        return WidgetDate.restore(p.getString("dateDay", fallback.day),
                p.getString("dateMonth", fallback.month), p.getString("dateYear", fallback.year),
                p.getInt("datePart", WidgetDate.AMOUNT), p.getBoolean("dateReplacing", true));
    }

    private static SharedPreferences.Editor writeDate(SharedPreferences.Editor edit, WidgetDate value) {
        return edit.putString("dateDay", value.day).putString("dateMonth", value.month)
                .putString("dateYear", value.year).putInt("datePart", value.part)
                .putBoolean("dateReplacing", value.replacing);
    }

    private static boolean isOurWidget(Context context, int id) {
        AppWidgetProviderInfo info = AppWidgetManager.getInstance(context).getAppWidgetInfo(id);
        return info != null && new ComponentName(context, QuickWidget.class).equals(info.provider);
    }

    @Override public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        for (int id : ids) {
            SharedPreferences p = draft(context, id);
            if (QUEUED.equals(p.getString("state", EDITING))
                    && context.getSystemService(JobScheduler.class).getPendingJob(id) == null) {
                schedule(context, id, p);
            }
            render(context, id);
        }
    }

    public static void refreshAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        for (int id : manager.getAppWidgetIds(new ComponentName(context, QuickWidget.class))) {
            render(context, id);
        }
    }

    @Override public void onDeleted(Context context, int[] ids) {
        for (int id : ids) {
            context.getSystemService(JobScheduler.class).cancel(id);
            draft(context, id).edit().clear().apply();
        }
    }

    @Override public void onReceive(Context context, Intent intent) {
        if (!ACTION.equals(intent.getAction())) {
            super.onReceive(context, intent);
            return;
        }
        int id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        String action = intent.getStringExtra("key");
        if (action == null || !isOurWidget(context, id)) return;
        change(context, id, action);
        render(context, id);
    }

    private static void change(Context context, int id, String action) {
        SharedPreferences p = draft(context, id);
        String state = p.getString("state", EDITING);
        if (QUEUED.equals(state)) return;
        if ("save".equals(action)) {
            submit(context, id, p);
            return;
        }
        if (FAILED.equals(state)) {
            if ("abandon".equals(action)) {
                if (p.getBoolean("confirmAbandon", false)) {
                    clearSubmission(p).putString("amount", "").putString("status", "Nouvelle saisie.").commit();
                } else {
                    p.edit().putBoolean("confirmAbandon", true)
                            .putString("status", "Vérifie tes comptes avant de ressaisir cette opération.").apply();
                }
            }
            return;
        }
        String amount = p.getString("amount", "");
        SharedPreferences.Editor edit = p.edit().remove("status");
        if ("facture".equals(action) || "budget".equals(action)) {
            edit.putString("target", action);
        } else if ("Jason".equals(action) || "Aurore".equals(action)) {
            edit.putString("payer", action);
        } else if ("date".equals(action)) {
            WidgetDate selected = dateDraft(p).select(WidgetDate.DAY);
            writeDate(edit, selected).putString("status", selected.hint());
        } else if ("amount".equals(action)) {
            edit.putInt("datePart", WidgetDate.AMOUNT).putBoolean("dateReplacing", true)
                    .putString("status", "Saisis le montant.");
        } else if (dateDraft(p).part != WidgetDate.AMOUNT
                && ("back".equals(action) || action.length() == 1)) {
            WidgetDate date = dateDraft(p);
            WidgetDate next = "back".equals(action) ? date.erase() : date.append(action.charAt(0));
            writeDate(edit, next);
            if (next.part == WidgetDate.AMOUNT) {
                try {
                    next.timestamp(ZoneId.systemDefault());
                    edit.putString("status", "Date : " + next.display() + ". Saisis le montant.");
                } catch (DateTimeException invalid) {
                    edit.putString("status", invalid.getMessage());
                }
            } else edit.putString("status", next.hint());
        } else if ("back".equals(action)) {
            edit.putString("amount", WidgetAmount.erase(amount));
        } else if (action.length() == 1) {
            char key = action.charAt(0);
            String next = WidgetAmount.append(amount, key);
            edit.putString("amount", next);
            if (amount.equals(next) && !("0".equals(amount) && key == '0')) {
                edit.putString("status", "Montant limité à deux décimales et 100 000 000 €.");
            }
        }
        edit.apply();
    }

    private static void submit(Context context, int id, SharedPreferences p) {
        AccountsStore store = new AccountsStore(context);
        String uid = store.getUid();
        if (uid == null) {
            p.edit().putString("status", "Connecte ton compte pour enregistrer.").apply();
            return;
        }
        if (p.contains("operation")) {
            if (!uid.equals(p.getString("uid", null))) {
                p.edit().putString("status", "Reconnecte le compte utilisé lors de la saisie.").apply();
                return;
            }
        } else {
            long cents = WidgetAmount.cents(p.getString("amount", ""));
            String payer = p.getString("payer", "");
            if (cents <= 0 || payer.isEmpty()) {
                p.edit().putString("status", cents <= 0 ? "Saisis un montant supérieur à zéro."
                        : "Choisis Jason ou Aurore.").apply();
                return;
            }
            WidgetDate date = dateDraft(p);
            final long timestamp;
            final String month;
            try {
                timestamp = date.timestamp(ZoneId.systemDefault());
                month = date.monthKey();
            } catch (DateTimeException invalid) {
                writeDate(p.edit(), date.select(WidgetDate.DAY))
                        .putString("status", invalid.getMessage()).apply();
                return;
            }
            final String label;
            final String comment;
            try {
                label = WidgetReason.required(p.getString("reason", ""));
                comment = WidgetReason.comment(p.getString("comment", ""));
            } catch (IllegalArgumentException invalid) {
                p.edit().putString("status", invalid.getMessage()).apply();
                return;
            }
            // Persist date, amount and label together. Retries reuse this immutable snapshot.
            boolean stored = writeDate(p.edit(), date.select(WidgetDate.AMOUNT))
                    .putString("operation", UUID.randomUUID().toString())
                    .putString("uid", uid).putLong("timestamp", timestamp).putString("month", month)
                    .putLong("cents", cents).putString("operationLabel", label)
                    .putString("operationComment", comment).putString("state", QUEUED).commit();
            if (!stored) {
                p.edit().putString("state", FAILED).putString("status", "Stockage local indisponible.").apply();
                return;
            }
        }
        boolean queued = p.edit().putString("state", QUEUED).remove("confirmAbandon")
                .putString("status", "Envoi préparé. Android va le transmettre dès que possible.").commit();
        if (queued) {
            schedule(context, id, p);
        } else {
            p.edit().putString("state", FAILED).putString("status", "Impossible de conserver la demande.").apply();
        }
    }

    private static void schedule(Context context, int id, SharedPreferences p) {
        PersistableBundle extras = new PersistableBundle();
        extras.putString("operation", p.getString("operation", ""));
        JobInfo.Builder builder = new JobInfo.Builder(id, new ComponentName(context, DeliveryService.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPersisted(true)
                .setExtras(extras);
        JobScheduler scheduler = context.getSystemService(JobScheduler.class);
        // A widget tap is a short user-requested operation, not periodic maintenance.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            try {
                if (scheduler.schedule(builder.setExpedited(true).build()) == JobScheduler.RESULT_SUCCESS) return;
            } catch (IllegalStateException | SecurityException unavailable) {
                // Keep the durable ordinary job when accelerated execution is unavailable.
            }
            builder.setExpedited(false);
        }
        try {
            if (scheduler.schedule(builder.build()) == JobScheduler.RESULT_SUCCESS) return;
        } catch (IllegalStateException | SecurityException unavailable) {
            // Some launcher profiles disallow persistent background work.
        }
        p.edit().putString("state", FAILED).putString("status", "Planification indisponible. Réessaie.").apply();
    }

    /** Opening the companion resumes existing pending operations, preserving their UUID and data. */
    public static void resumePending(Context context) {
        String uid = new AccountsStore(context).getUid();
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        for (int id : manager.getAppWidgetIds(new ComponentName(context, QuickWidget.class))) {
            SharedPreferences p = draft(context, id);
            if (QUEUED.equals(p.getString("state", EDITING)) && DeliveryService.activeJobs.get(id) == null
                    && uid != null && uid.equals(p.getString("uid", null)))
                schedule(context, id, p);
            render(context, id);
        }
    }

    private static SharedPreferences.Editor clearSubmission(SharedPreferences p) {
        return p.edit().remove("operation").remove("uid").remove("timestamp").remove("month")
                .remove("cents").remove("confirmAbandon").remove("reason").remove("operationLabel")
                .remove("comment").remove("operationComment")
                .remove("dateDay").remove("dateMonth").remove("dateYear")
                .remove("datePart").remove("dateReplacing").putString("state", EDITING);
    }

    private static PendingIntent key(Context context, int id, String value) {
        Uri identity = new Uri.Builder().scheme("adeux-widget").authority("saisie")
                .appendPath(Integer.toString(id)).appendPath(value).build();
        Intent intent = new Intent(context, QuickWidget.class).setAction(ACTION).setData(identity)
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id).putExtra("key", value);
        return PendingIntent.getBroadcast(context, 0, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent reasonIntent(Context context, int id, boolean editComment) {
        Uri identity = new Uri.Builder().scheme("adeux-widget").authority("motif")
                .appendPath(Integer.toString(id)).appendPath(editComment ? "commentaire" : "motif").build();
        Intent intent = new Intent(context, WidgetReasonActivity.class).setData(identity)
                .putExtra("editComment", editComment).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(context, 0, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static void bind(RemoteViews view, int viewId, PendingIntent click, boolean enabled) {
        view.setOnClickPendingIntent(viewId, click);
        view.setBoolean(viewId, "setEnabled", enabled);
    }

    private static void segment(Context context, RemoteViews view, int widgetId, int viewId,
                                String key, boolean selected, boolean editable, String label) {
        view.setInt(viewId, "setBackgroundResource", selected ? R.drawable.quick_widget_selected : R.drawable.quick_widget_segment);
        view.setTextColor(viewId, selected ? DARK : LIGHT);
        view.setContentDescription(viewId, label + (selected ? ", sélectionné" : ""));
        bind(view, viewId, key(context, widgetId, key), editable);
    }

    private static void render(Context context, int id) {
        SharedPreferences p = draft(context, id);
        String target = p.getString("target", "facture");
        String payer = p.getString("payer", "");
        String amount = p.getString("amount", "");
        String state = p.getString("state", EDITING);
        String uid = new AccountsStore(context).getUid();
        boolean needsAccount = uid == null || (p.contains("uid") && !uid.equals(p.getString("uid", "")));
        boolean editable = EDITING.equals(state);
        boolean queued = QUEUED.equals(state);
        boolean failed = FAILED.equals(state);
        PendingIntent account = PendingIntent.getActivity(context, id, new Intent(context, MainActivity.class),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        RemoteViews view = new RemoteViews(context.getPackageName(), R.layout.quick_widget);
        view.setOnClickPendingIntent(R.id.widget_account, account);
        String display = (amount.isEmpty() ? "0" : amount) + " €";
        view.setTextViewText(R.id.widget_amount, display);
        view.setContentDescription(R.id.widget_amount, "Montant : " + display + ". Toucher pour saisir le montant.");
        bind(view, R.id.widget_amount, key(context, id, "amount"), editable);
        String reason = p.contains("operation")
                ? WidgetReason.submitted(p.getString("operationLabel", null), target)
                : p.getString("reason", "");
        String comment = p.contains("operation")
                ? WidgetReason.submittedComment(p.getString("operationComment", null)) : p.getString("comment", "");
        view.setTextViewText(R.id.widget_reason, reason.isEmpty() ? "Motif obligatoire…" : "Motif : " + reason);
        view.setContentDescription(R.id.widget_reason, (reason.isEmpty() ? "Motif obligatoire, non renseigné" : "Motif : " + reason)
                + (editable ? ". Toucher pour modifier." : ". Saisie en cours, motif conservé."));
        bind(view, R.id.widget_reason, reasonIntent(context, id, false), editable && !p.contains("operation"));
        view.setTextViewText(R.id.widget_comment, comment.isEmpty() ? "Commentaire (facultatif)…" : "Commentaire : " + comment);
        view.setContentDescription(R.id.widget_comment, (comment.isEmpty() ? "Commentaire facultatif, non renseigné" : "Commentaire : " + comment)
                + (editable ? ". Toucher pour modifier." : ". Saisie en cours, commentaire conservé."));
        bind(view, R.id.widget_comment, reasonIntent(context, id, true), editable && !p.contains("operation"));
        WidgetDate date = dateDraft(p);
        SpannableString dateText = new SpannableString("Date : " + date.display());
        if (editable && date.part != WidgetDate.AMOUNT) {
            int offset = 7 + (date.part == WidgetDate.DAY ? 0 : date.part == WidgetDate.MONTH ? 3 : 6);
            int length = date.part == WidgetDate.YEAR ? 4 : 2;
            dateText.setSpan(new BackgroundColorSpan(Color.rgb(220, 229, 210)), offset, offset + length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            dateText.setSpan(new ForegroundColorSpan(DARK), offset, offset + length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            dateText.setSpan(new StyleSpan(Typeface.BOLD), offset, offset + length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        }
        view.setTextViewText(R.id.widget_date, dateText);
        view.setContentDescription(R.id.widget_date, "Date : " + date.display()
                + (editable ? ". " + date.hint() : ". Saisie en cours, date conservée."));
        bind(view, R.id.widget_date, key(context, id, "date"), editable);
        segment(context, view, id, R.id.widget_edit_amount, "amount",
                date.part == WidgetDate.AMOUNT, editable, "Saisir le montant");
        segment(context, view, id, R.id.widget_bill, "facture", "facture".equals(target), editable, "Facture maison");
        segment(context, view, id, R.id.widget_budget, "budget", "budget".equals(target), editable, "Budget du mois");
        segment(context, view, id, R.id.widget_jason, "Jason", "Jason".equals(payer), editable, "Payé par Jason");
        segment(context, view, id, R.id.widget_aurore, "Aurore", "Aurore".equals(payer), editable, "Payé par Aurore");
        for (int i = 0; i < DIGIT_IDS.length; i++) bind(view, DIGIT_IDS[i], key(context, id, Integer.toString(i)), editable);
        bind(view, R.id.widget_decimal, key(context, id, ","), editable && date.part == WidgetDate.AMOUNT);
        bind(view, R.id.widget_backspace, key(context, id, "back"), editable);
        String button = queued ? "En attente…" : needsAccount ? "Connecter le compte" : failed ? "Réessayer" : "Enregistrer";
        view.setTextViewText(R.id.widget_save, button);
        bind(view, R.id.widget_save, needsAccount ? account : key(context, id, "save"), !queued);
        view.setTextViewText(R.id.widget_abandon, p.getBoolean("confirmAbandon", false) ? "Confirmer l’abandon" : "Nouvelle saisie");
        view.setViewVisibility(R.id.widget_abandon, failed ? View.VISIBLE : View.GONE);
        bind(view, R.id.widget_abandon, key(context, id, "abandon"), failed);
        String defaultStatus = date.part == WidgetDate.AMOUNT
                ? context.getString(R.string.widget_initial_status) : date.hint();
        view.setTextViewText(R.id.widget_status, p.getString("status", defaultStatus));
        view.setTextColor(R.id.widget_status, failed ? ALERT : LIGHT);
        AppWidgetManager.getInstance(context).updateAppWidget(id, view);
    }

    /** Jobs do network I/O off the launcher thread and resume with the original operation ID. */
    public static final class DeliveryService extends JobService {
        private final ExecutorService executor = Executors.newFixedThreadPool(2);
        private final Handler main = new Handler(Looper.getMainLooper());
        private static final SparseArray<JobParameters> activeJobs = new SparseArray<>();

        @Override public boolean onStartJob(JobParameters params) {
            int id = params.getJobId();
            SharedPreferences p = draft(this, id);
            String operation = params.getExtras().getString("operation", "");
            if (operation.isEmpty() || !operation.equals(p.getString("operation", ""))) return false;
            String target = p.getString("target", "facture");
            String payer = p.getString("payer", "");
            long cents = p.getLong("cents", 0);
            long timestamp = p.getLong("timestamp", 0);
            String month = p.getString("month", "");
            String uid = p.getString("uid", "");
            // Old pending operations predate custom labels; retain their original fallback.
            String label = WidgetReason.submitted(p.getString("operationLabel", null), target);
            String comment = WidgetReason.submittedComment(p.getString("operationComment", null));
            activeJobs.put(id, params);
            p.edit().putString("status", "Envoi en cours…").apply();
            render(this, id);
            executor.execute(() -> {
                String error = null;
                try {
                    new AccountsStore(this).save(uid, operation, target, payer, cents, label, comment, timestamp, month);
                } catch (Exception e) {
                    error = e.getMessage() == null ? "Échec de l’envoi. Vérifie ta connexion." : e.getMessage();
                }
                final String message = error;
                main.post(() -> {
                    if (activeJobs.get(id) != params) return;
                    activeJobs.remove(id);
                    if (operation.equals(p.getString("operation", ""))) {
                        if (message == null) {
                            String amount = p.getString("amount", "");
                            String saved = "facture".equals(target) ? "Facture enregistrée" : "Budget enregistré";
                            clearSubmission(p).putString("amount", "").putString("status", saved + " · " + amount + " €").commit();
                        } else {
                            p.edit().putString("state", FAILED).putString("status", message).commit();
                        }
                        render(this, id);
                    }
                    jobFinished(params, false);
                });
            });
            return true;
        }

        @Override public boolean onStopJob(JobParameters params) {
            int id = params.getJobId();
            activeJobs.remove(id);
            SharedPreferences p = draft(this, id);
            boolean retry = QUEUED.equals(p.getString("state", EDITING))
                    && params.getExtras().getString("operation", "").equals(p.getString("operation", ""));
            if (retry) {
                p.edit().putString("status", "Envoi suspendu par Android. Reprise programmée.").apply();
                render(this, id);
            }
            return retry;
        }

        @Override public void onDestroy() {
            activeJobs.clear();
            executor.shutdownNow();
            super.onDestroy();
        }
    }
}
