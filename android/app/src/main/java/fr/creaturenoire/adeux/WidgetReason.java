package fr.creaturenoire.adeux;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/** Text validation, immutable submission details and legacy-compatible identity fields. */
final class WidgetReason {
    static final int MAX_LENGTH = 80;
    static final int COMMENT_MAX_LENGTH = 2000;

    private WidgetReason() {}

    static String clean(String value) {
        String text = trim(value);
        if (text.length() > MAX_LENGTH)
            throw new IllegalArgumentException("Le motif doit tenir en 80 caractères.");
        return text;
    }

    private static String trim(String value) {
        if (value == null) return "";
        int start = 0, end = value.length();
        while (start < end && blank(value.charAt(start))) start++;
        while (end > start && blank(value.charAt(end - 1))) end--;
        return value.substring(start, end);
    }

    private static boolean blank(char value) {
        return Character.isWhitespace(value) || Character.isSpaceChar(value) || value == '\ufeff';
    }

    static String required(String value) {
        String text = clean(value);
        if (text.isEmpty()) throw new IllegalArgumentException("Indique le motif de cette dépense.");
        return text;
    }

    static String comment(String value) {
        String text = trim(value);
        if (text.length() > COMMENT_MAX_LENGTH)
            throw new IllegalArgumentException("Le commentaire doit tenir en 2 000 caractères.");
        return text;
    }

    static String submitted(String snapshot, String target) {
        // Old queued or failed entries must retain the label in their original fingerprint.
        return snapshot == null ? ("facture".equals(target) ? "Facture maison" : "Dépense du budget") : snapshot;
    }

    static String submittedComment(String snapshot) {
        // Never consult a live draft when retrying an existing operation.
        return snapshot == null ? "" : snapshot;
    }

    static List<Object> identityFields(String target, String payer, long cents, String label,
                                      long timestamp, String month, String comment) {
        List<Object> fields = new ArrayList<>(Arrays.asList(target, payer, cents, label, timestamp, month));
        String note = comment(comment);
        // Keep the exact six historical JSON-array items for old operations and empty comments.
        if (!note.isEmpty()) fields.add(note);
        return fields;
    }
}
