package fr.creaturenoire.adeux;

/** Small, shared contract for editable reasons and immutable submission labels. */
final class WidgetReason {
    static final int MAX_LENGTH = 80;

    private WidgetReason() {}

    static String clean(String value) {
        String text = value == null ? "" : value.trim();
        if (text.length() > MAX_LENGTH)
            throw new IllegalArgumentException("Le motif doit tenir en 80 caractères.");
        return text;
    }

    static String label(String reason, String target) {
        String text = clean(reason);
        return text.isEmpty() ? defaultLabel(target) : text;
    }

    static String submitted(String snapshot, String target) {
        // Never consult the editable draft for an existing operation.
        return snapshot == null ? defaultLabel(target) : snapshot;
    }

    private static String defaultLabel(String target) {
        return "facture".equals(target) ? "Facture maison" : "Dépense du budget";
    }
}
