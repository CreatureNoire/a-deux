package fr.creaturenoire.adeux;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.res.ColorStateList;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.text.InputFilter;
import android.text.InputType;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

/** Native text editor for a RemoteViews widget, which cannot host an EditText. */
public final class WidgetReasonActivity extends Activity {
    private static final int PAPER = 0xfff2ecdc, INK = 0xff183c31, GOLD = 0xffb99752;
    private static final int MUTED = 0xff536654, SAGE = 0xffdce5d2;
    private static final int MATCH = LinearLayout.LayoutParams.MATCH_PARENT;
    private static final int WRAP = LinearLayout.LayoutParams.WRAP_CONTENT;
    private int widgetId;
    private EditText reason;
    private EditText comment;
    private TextView error;

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        widgetId = getIntent().getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,
                AppWidgetManager.INVALID_APPWIDGET_ID);
        if (!QuickWidget.canEditReason(this, widgetId)) {
            finish();
            return;
        }
        setTitle("Motif et commentaire");
        setFinishOnTouchOutside(true);
        getWindow().setBackgroundDrawable(surface(PAPER, GOLD, 22));
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE
                | WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE);

        ScrollView scroll = new ScrollView(this);
        LinearLayout page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setPadding(dp(22), dp(23), dp(22), dp(16));
        scroll.addView(page);

        TextView title = text("Motif et commentaire", 25, INK);
        title.setTypeface(Typeface.create("serif", Typeface.BOLD));
        page.addView(title);
        TextView hint = text("Motif obligatoire · 80 caractères maximum", 14, MUTED);
        LinearLayout.LayoutParams hintSpace = new LinearLayout.LayoutParams(MATCH, WRAP);
        hintSpace.topMargin = dp(7);
        page.addView(hint, hintSpace);

        reason = new EditText(this);
        reason.setId(R.id.widget_reason_input);
        reason.setSaveEnabled(false);
        reason.setTextColor(INK);
        reason.setHintTextColor(MUTED);
        reason.setTextSize(18);
        reason.setHint("Ex. Courses, électricité…");
        reason.setContentDescription("Motif de la dépense, obligatoire");
        reason.setSingleLine(true);
        reason.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        reason.setImeOptions(EditorInfo.IME_ACTION_NEXT);
        reason.setFilters(new InputFilter[] { new InputFilter.LengthFilter(WidgetReason.MAX_LENGTH) });
        reason.setPadding(dp(12), dp(12), dp(12), dp(12));
        reason.setBackground(surface(0xfffffaf0, GOLD, 12));
        String value = saved == null ? QuickWidget.draftReason(this, widgetId) : saved.getString("reason", "");
        reason.setText(value);
        int start = saved == null ? value.length() : saved.getInt("selectionStart", value.length());
        int end = saved == null ? value.length() : saved.getInt("selectionEnd", value.length());
        start = Math.max(0, Math.min(start, reason.length()));
        end = Math.max(start, Math.min(end, reason.length()));
        reason.setSelection(start, end);
        LinearLayout.LayoutParams inputSpace = new LinearLayout.LayoutParams(MATCH, WRAP);
        inputSpace.topMargin = dp(18);
        page.addView(reason, inputSpace);

        TextView commentLabel = text("Commentaire facultatif", 16, INK);
        LinearLayout.LayoutParams labelSpace = new LinearLayout.LayoutParams(MATCH, WRAP);
        labelSpace.topMargin = dp(18);
        page.addView(commentLabel, labelSpace);
        TextView commentHint = text("Une précision à garder · 2 000 caractères maximum", 13, MUTED);
        page.addView(commentHint);
        comment = new EditText(this);
        comment.setId(R.id.widget_comment_input);
        comment.setSaveEnabled(false);
        comment.setTextColor(INK);
        comment.setHintTextColor(MUTED);
        comment.setTextSize(16);
        comment.setHint("Ex. Une partie sera remboursée…");
        comment.setContentDescription("Commentaire facultatif");
        comment.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
                | InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        comment.setMinLines(2);
        comment.setMaxLines(4);
        comment.setGravity(Gravity.TOP | Gravity.START);
        comment.setImeOptions(EditorInfo.IME_ACTION_DONE);
        comment.setFilters(new InputFilter[] { new InputFilter.LengthFilter(WidgetReason.COMMENT_MAX_LENGTH) });
        comment.setPadding(dp(12), dp(12), dp(12), dp(12));
        comment.setBackground(surface(0xfffffaf0, GOLD, 12));
        String note = saved == null ? QuickWidget.draftComment(this, widgetId) : saved.getString("comment", "");
        comment.setText(note);
        int noteStart = saved == null ? note.length() : saved.getInt("commentStart", note.length());
        int noteEnd = saved == null ? note.length() : saved.getInt("commentEnd", note.length());
        noteStart = Math.max(0, Math.min(noteStart, comment.length()));
        noteEnd = Math.max(noteStart, Math.min(noteEnd, comment.length()));
        comment.setSelection(noteStart, noteEnd);
        LinearLayout.LayoutParams commentSpace = new LinearLayout.LayoutParams(MATCH, WRAP);
        commentSpace.topMargin = dp(8);
        page.addView(comment, commentSpace);
        comment.setOnEditorActionListener((view, action, event) -> {
            if (action == EditorInfo.IME_ACTION_DONE) {
                saveReason();
                return true;
            }
            return false;
        });

        error = text("", 14, 0xff983d32);
        error.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        LinearLayout.LayoutParams errorSpace = new LinearLayout.LayoutParams(MATCH, WRAP);
        errorSpace.topMargin = dp(8);
        page.addView(error, errorSpace);

        LinearLayout actions = new LinearLayout(this);
        actions.setGravity(Gravity.END | Gravity.CENTER_VERTICAL);
        Button cancel = button("Annuler", false);
        Button save = button("Valider", true);
        LinearLayout.LayoutParams cancelSpace = new LinearLayout.LayoutParams(0, dp(48), 1);
        cancelSpace.setMarginEnd(dp(8));
        actions.addView(cancel, cancelSpace);
        actions.addView(save, new LinearLayout.LayoutParams(0, dp(48), 1));
        LinearLayout.LayoutParams actionsSpace = new LinearLayout.LayoutParams(MATCH, WRAP);
        actionsSpace.topMargin = dp(10);
        page.addView(actions, actionsSpace);
        cancel.setOnClickListener(v -> finish());
        save.setOnClickListener(v -> saveReason());
        reason.setOnEditorActionListener((view, action, event) -> {
            boolean enter = event != null && event.getKeyCode() == KeyEvent.KEYCODE_ENTER
                    && event.getAction() == KeyEvent.ACTION_DOWN;
            if (action == EditorInfo.IME_ACTION_NEXT || enter) {
                comment.requestFocus();
                return true;
            }
            return false;
        });
        setContentView(scroll);
        getWindow().setLayout(Math.min(getResources().getDisplayMetrics().widthPixels - dp(28), dp(480)), WRAP);
        boolean focusComment = saved == null
                ? getIntent().getBooleanExtra("editComment", false) && !WidgetReason.clean(value).isEmpty()
                : saved.getBoolean("focusComment", false);
        if (focusComment) comment.requestFocus();
        else reason.requestFocus();
    }

    @Override protected void onSaveInstanceState(Bundle saved) {
        if (reason != null) {
            saved.putString("reason", reason.getText().toString());
            saved.putInt("selectionStart", reason.getSelectionStart());
            saved.putInt("selectionEnd", reason.getSelectionEnd());
        }
        if (comment != null) {
            saved.putString("comment", comment.getText().toString());
            saved.putInt("commentStart", comment.getSelectionStart());
            saved.putInt("commentEnd", comment.getSelectionEnd());
            saved.putBoolean("focusComment", comment.hasFocus());
        }
        super.onSaveInstanceState(saved);
    }

    private void saveReason() {
        if (!QuickWidget.canEditReason(this, widgetId)) {
            Toast.makeText(this, "Cette saisie ne peut plus être modifiée.", Toast.LENGTH_SHORT).show();
            finish();
            return;
        }
        try {
            WidgetReason.required(reason.getText().toString());
            if (QuickWidget.saveReason(this, widgetId, reason.getText().toString(), comment.getText().toString())) {
                finish();
            } else {
                error.setText("Le téléphone ne peut pas conserver la saisie. Réessaie.");
            }
        } catch (IllegalArgumentException invalid) {
            error.setText(invalid.getMessage());
            if (WidgetReason.clean(reason.getText().toString()).isEmpty()) {
                reason.setError(invalid.getMessage());
                reason.requestFocus();
            }
        }
    }

    private TextView text(String value, int size, int color) {
        TextView view = new TextView(this);
        view.setText(value);
        view.setTextSize(size);
        view.setTextColor(color);
        return view;
    }

    private Button button(String label, boolean primary) {
        Button button = new Button(this);
        button.setText(label);
        button.setTextSize(15);
        button.setAllCaps(false);
        button.setTextColor(primary ? PAPER : INK);
        button.setBackgroundTintList(ColorStateList.valueOf(primary ? INK : SAGE));
        button.setPadding(dp(8), 0, dp(8), 0);
        return button;
    }

    private GradientDrawable surface(int fill, int border, int radius) {
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(fill);
        shape.setCornerRadius(dp(radius));
        shape.setStroke(dp(1), border);
        return shape;
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
}
