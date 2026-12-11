package fr.creaturenoire.adeux;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.text.TextUtils;
import android.util.Patterns;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.io.IOException;
import java.util.HashSet;
import java.util.Set;

/** Account and launcher setup for the native À deux home-screen widget. */
public final class MainActivity extends Activity {
    private static final int PAPER = 0xfff2ecdc;
    private static final int PANEL = 0xfffffaf0;
    private static final int INK = 0xff183c31;
    private static final int MUTED = 0xff536654;
    private static final int LINE = 0xffc7bb9b;
    private static final int FOREST = 0xff245541;
    private static final int GOLD = 0xffb99752;
    private static final int ERROR = 0xff983d32;
    private static final int MATCH = LinearLayout.LayoutParams.MATCH_PARENT;
    private static final int WRAP = LinearLayout.LayoutParams.WRAP_CONTENT;
    private static final String MANUAL =
            "Sur l’écran d’accueil du téléphone, fais un appui long sur un espace vide. "
            + "Ouvre Widgets, cherche « A-deux », puis maintiens le widget pour le placer.";

    private static AccountSession session;
    private LinearLayout login;
    private LinearLayout connected;
    private EditText email;
    private EditText password;
    private Button submit;
    private Button logout;
    private Button pin;
    private TextView connectedEmail;
    private TextView accountStatus;
    private TextView widgetHelp;
    private String widgetMessage = "";

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        if (session == null) session = new AccountSession(getApplicationContext());
        getWindow().setStatusBarColor(PAPER);
        getWindow().setNavigationBarColor(PAPER);
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE
                | WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_HIDDEN);

        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.setBackgroundColor(PAPER);
        scroll.setFitsSystemWindows(true);
        FrameLayout surface = new FrameLayout(this);
        scroll.addView(surface);
        LinearLayout page = column();
        page.setFocusableInTouchMode(true);
        page.setPadding(dp(20), dp(24), dp(20), dp(32));
        int width = Math.min(getResources().getDisplayMetrics().widthPixels, dp(520));
        surface.addView(page, new FrameLayout.LayoutParams(width, WRAP, Gravity.TOP | Gravity.CENTER_HORIZONTAL));

        LinearLayout brand = new LinearLayout(this);
        brand.setGravity(Gravity.CENTER_VERTICAL);
        brand.addView(new BrandMark(this), new LinearLayout.LayoutParams(dp(42), dp(35)));
        TextView wordmark = text("A-deux", 30, INK, true);
        wordmark.setTypeface(Typeface.create("serif", Typeface.BOLD));
        wordmark.setLetterSpacing(0.015f);
        brand.addView(wordmark);
        page.addView(brand);
        page.addView(new ElvenDivider(this), new LinearLayout.LayoutParams(MATCH, dp(30)));
        add(page, heading("Le widget du foyer", 34), 7);
        add(page, text("Enregistre une facture ou une dépense depuis ton écran d’accueil.", 16, MUTED, false), 6);

        LinearLayout accountCard = card(page);
        login = column();
        accountCard.addView(login);
        add(login, heading("Connexion", 23), 0);
        add(login, text("Utilise l’adresse e-mail et le mot de passe de ton compte A-deux.", 15, MUTED, false), 5);
        email = input(login, "Adresse e-mail", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS);
        email.setAutofillHints(View.AUTOFILL_HINT_USERNAME, View.AUTOFILL_HINT_EMAIL_ADDRESS);
        email.setImeOptions(EditorInfo.IME_ACTION_NEXT);
        password = input(login, "Mot de passe", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        password.setAutofillHints(View.AUTOFILL_HINT_PASSWORD);
        password.setSaveEnabled(false);
        password.setImeOptions(EditorInfo.IME_ACTION_DONE);
        password.setOnEditorActionListener((view, action, event) -> {
            boolean enter = event != null && event.getKeyCode() == KeyEvent.KEYCODE_ENTER
                    && event.getAction() == KeyEvent.ACTION_DOWN;
            if (action == EditorInfo.IME_ACTION_DONE || enter) {
                signIn();
                return true;
            }
            return false;
        });
        submit = button(login, "Se connecter", true);
        submit.setOnClickListener(v -> signIn());

        connected = column();
        accountCard.addView(connected);
        add(connected, heading("Compte connecté", 23), 0);
        connectedEmail = text("", 16, MUTED, false);
        add(connected, connectedEmail, 7);
        logout = button(connected, "Se déconnecter", false);
        logout.setOnClickListener(v -> session.perform(true, null, null));
        accountStatus = text("", 14, ERROR, false);
        accountStatus.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        add(accountCard, accountStatus, 10);

        LinearLayout installation = card(page);
        add(installation, heading("Sur l’écran d’accueil", 23), 0);
        widgetHelp = text("", 15, MUTED, false);
        widgetHelp.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        add(installation, widgetHelp, 7);
        pin = button(installation, "Ajouter le widget", true);
        pin.setOnClickListener(v -> addWidget());

        if (saved != null) {
            email.setText(saved.getString("email", ""));
            widgetMessage = saved.getString("widgetMessage", "");
        }
        setContentView(scroll);
        updateScreen();
    }

    @Override protected void onStart() {
        super.onStart();
        session.screens.add(this);
        updateScreen();
        QuickWidget.resumePending(this);
    }

    @Override protected void onStop() {
        session.screens.remove(this);
        super.onStop();
    }

    @Override protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        out.putString("email", email.getText().toString());
        out.putString("widgetMessage", widgetMessage);
    }

    private void updateScreen() {
        boolean signedIn = !TextUtils.isEmpty(session.store.getUid());
        login.setVisibility(signedIn ? View.GONE : View.VISIBLE);
        connected.setVisibility(signedIn ? View.VISIBLE : View.GONE);
        if (signedIn) {
            connectedEmail.setText(session.store.getEmail());
            if (password.length() > 0) password.setText("");
        }
        email.setEnabled(!session.busy);
        password.setEnabled(!session.busy);
        submit.setEnabled(!session.busy);
        logout.setEnabled(!session.busy);
        submit.setText(session.busy ? "Connexion en cours…" : "Se connecter");
        logout.setText(session.busy ? "Déconnexion en cours…" : "Se déconnecter");
        accountStatus.setText(session.error);
        accountStatus.setVisibility(session.error.isEmpty() ? View.GONE : View.VISIBLE);

        boolean supported = AppWidgetManager.getInstance(this).isRequestPinAppWidgetSupported();
        pin.setVisibility(supported ? View.VISIBLE : View.GONE);
        String help = supported
                ? "Ajoute le widget pour choisir « Facture maison » ou « Budget » sans ouvrir le site."
                : MANUAL;
        widgetHelp.setText(widgetMessage.isEmpty() ? help : widgetMessage);
    }

    private void signIn() {
        if (session.busy) return;
        String address = email.getText().toString().trim();
        if (!Patterns.EMAIL_ADDRESS.matcher(address).matches()) {
            email.setError("Saisis une adresse e-mail valide.");
            email.requestFocus();
            return;
        }
        if (password.length() == 0) {
            password.setError("Saisis le mot de passe de ton compte.");
            password.requestFocus();
            return;
        }
        InputMethodManager keyboard = getSystemService(InputMethodManager.class);
        if (keyboard != null) keyboard.hideSoftInputFromWindow(password.getWindowToken(), 0);
        session.perform(false, address, password.getText().toString());
    }

    private void addWidget() {
        try {
            AppWidgetManager manager = AppWidgetManager.getInstance(this);
            ComponentName provider = new ComponentName(this, QuickWidget.class);
            if (manager.isRequestPinAppWidgetSupported() && manager.requestPinAppWidget(provider, null, null)) {
                widgetMessage = "Confirme l’ajout sur ton écran d’accueil.\n\n" + MANUAL;
            } else {
                widgetMessage = MANUAL;
            }
        } catch (IllegalStateException | SecurityException unavailable) {
            widgetMessage = MANUAL;
        }
        widgetHelp.setText(widgetMessage);
    }

    /** One login at a time even if a widget opens a second Activity during rotation. */
    private static final class AccountSession {
        final Context context;
        final AccountsStore store;
        final Handler main = new Handler(Looper.getMainLooper());
        final Set<MainActivity> screens = new HashSet<>();
        String error = "";
        boolean busy;

        AccountSession(Context context) {
            this.context = context;
            this.store = new AccountsStore(context);
        }

        void perform(boolean signingOut, String email, String password) {
            if (busy) return;
            busy = true;
            error = "";
            for (MainActivity screen : screens) screen.updateScreen();
            new Thread(() -> {
                String message = "";
                try {
                    if (signingOut) store.signOut();
                    else store.signIn(email, password);
                } catch (IOException failure) {
                    message = failure.getLocalizedMessage();
                    if (TextUtils.isEmpty(message)) message = "L’opération a échoué. Vérifie ta connexion et réessaie.";
                } catch (RuntimeException failure) {
                    message = "Le téléphone n’a pas pu terminer l’opération. Réessaie.";
                }
                final String result = message;
                main.post(() -> {
                    busy = false;
                    error = result;
                    if (error.isEmpty()) {
                        if (signingOut) QuickWidget.refreshAll(context);
                        else QuickWidget.resumePending(context);
                    }
                    for (MainActivity screen : screens) screen.updateScreen();
                });
            }, "adeux-compte").start();
        }
    }

    private LinearLayout column() {
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        return layout;
    }

    private LinearLayout card(LinearLayout parent) {
        LinearLayout box = column();
        box.setPadding(dp(19), dp(20), dp(19), dp(20));
        box.setBackground(background(PANEL, LINE, 14));
        add(parent, box, 18);
        return box;
    }

    private TextView text(String value, int sp, int color, boolean bold) {
        TextView view = new TextView(this);
        view.setText(value);
        view.setTextColor(color);
        view.setTextSize(sp);
        view.setTypeface(Typeface.create(bold ? "sans-serif-medium" : "sans-serif", Typeface.NORMAL));
        return view;
    }

    private TextView heading(String value, int sp) {
        TextView view = text(value, sp, INK, true);
        view.setTypeface(Typeface.create("serif", Typeface.NORMAL));
        view.setLetterSpacing(0.005f);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) view.setAccessibilityHeading(true);
        return view;
    }

    private EditText input(LinearLayout parent, String label, int type) {
        TextView caption = text(label, 14, INK, true);
        add(parent, caption, 14);
        EditText field = new EditText(this);
        field.setId(View.generateViewId());
        caption.setLabelFor(field.getId());
        field.setSingleLine(true);
        field.setInputType(type);
        field.setTypeface(Typeface.DEFAULT);
        field.setTextColor(INK);
        field.setTextSize(17);
        field.setPadding(dp(12), dp(8), dp(12), dp(8));
        field.setMinHeight(dp(48));
        android.graphics.drawable.StateListDrawable inputBackground = new android.graphics.drawable.StateListDrawable();
        inputBackground.addState(new int[]{android.R.attr.state_focused}, background(PANEL, FOREST, 8));
        inputBackground.addState(new int[]{}, background(PANEL, LINE, 8));
        field.setBackground(inputBackground);
        add(parent, field, 5);
        return field;
    }

    private Button button(LinearLayout parent, String label, boolean filled) {
        Button button = new Button(this);
        button.setText(label);
        button.setAllCaps(false);
        button.setTextColor(filled ? Color.WHITE : FOREST);
        button.setTextSize(16);
        button.setMinHeight(dp(48));
        button.setStateListAnimator(null);
        button.setBackgroundTintList(null);
        button.setBackground(new RippleDrawable(ColorStateList.valueOf(0x33b99752),
                background(filled ? FOREST : PANEL, filled ? GOLD : LINE, 10), null));
        add(parent, button, 16);
        return button;
    }

    private GradientDrawable background(int fill, int stroke, int radius) {
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(fill);
        shape.setCornerRadius(dp(radius));
        shape.setStroke(dp(1), stroke);
        return shape;
    }

    private void add(LinearLayout parent, View child, int marginTop) {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(MATCH, WRAP);
        params.topMargin = dp(marginTop);
        parent.addView(child, params);
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    /** Fine vine ornament; excluded from the reading and focus order. */
    private static final class ElvenDivider extends View {
        private final Paint ink = new Paint(Paint.ANTI_ALIAS_FLAG);
        ElvenDivider(Context context) {
            super(context);
            setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        }
        @Override protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            canvas.save();
            canvas.scale(getWidth() / 400f, getHeight() / 30f);
            ink.setColor(LINE);
            ink.setStrokeWidth(1);
            canvas.drawLine(0, 15, 179, 15, ink);
            canvas.drawLine(221, 15, 400, 15, ink);
            ink.setColor(GOLD);
            ink.setStyle(Paint.Style.STROKE);
            Path leaf = new Path();
            leaf.moveTo(187, 15);
            leaf.cubicTo(195, 13, 200, 8, 200, 4);
            leaf.cubicTo(200, 8, 205, 13, 213, 15);
            leaf.cubicTo(205, 17, 200, 22, 200, 26);
            leaf.cubicTo(200, 22, 195, 17, 187, 15);
            canvas.drawPath(leaf, ink);
            canvas.drawLine(180, 15, 220, 15, ink);
            canvas.restore();
        }
    }

    private static final class BrandMark extends View {
        private final Paint ring = new Paint(Paint.ANTI_ALIAS_FLAG);

        BrandMark(Context context) {
            super(context);
            ring.setStyle(Paint.Style.STROKE);
            ring.setStrokeCap(Paint.Cap.ROUND);
            setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        }

        private void drawRing(Canvas canvas, int color, float centerX, float centerY, float rotation) {
            canvas.save();
            canvas.rotate(rotation, centerX, centerY);
            ring.setColor(color);
            ring.setStrokeWidth(1.7f);
            canvas.drawOval(centerX - 8.5f, centerY - 12, centerX + 8.5f, centerY + 12, ring);
            ring.setStrokeWidth(0.65f);
            canvas.drawOval(centerX - 6.7f, centerY - 10.1f, centerX + 6.7f, centerY + 10.1f, ring);
            Path leaf = new Path();
            leaf.moveTo(centerX, centerY - 14);
            leaf.cubicTo(centerX - 4, centerY - 11, centerX - 3.5f, centerY - 8, centerX, centerY - 6);
            leaf.cubicTo(centerX + 3.5f, centerY - 8, centerX + 4, centerY - 11, centerX, centerY - 14);
            ring.setStrokeWidth(0.85f);
            canvas.drawPath(leaf, ring);
            canvas.drawLine(centerX, centerY - 14, centerX, centerY - 6, ring);
            canvas.restore();
        }

        @Override protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            canvas.save();
            canvas.scale(getWidth() / 42f, getHeight() / 35f);
            drawRing(canvas, GOLD, 15, 19, 26);
            drawRing(canvas, FOREST, 26, 17, -23);
            canvas.restore();
        }
    }
}
