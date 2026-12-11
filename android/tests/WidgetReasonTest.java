package fr.creaturenoire.adeux;

import java.util.Arrays;
import java.util.List;

public final class WidgetReasonTest {
    private static int checks;
    private static void equal(Object expected, Object actual) {
        checks++;
        if (!expected.equals(actual)) throw new AssertionError(expected + " != " + actual);
    }
    private static void invalidReason(String value) {
        checks++;
        try { WidgetReason.required(value); throw new AssertionError("Accepted invalid reason"); }
        catch (IllegalArgumentException expected) {}
    }
    private static void invalidComment(String value) {
        checks++;
        try { WidgetReason.comment(value); throw new AssertionError("Accepted invalid comment"); }
        catch (IllegalArgumentException expected) {}
    }
    public static void main(String[] args) {
        invalidReason(null);
        invalidReason("");
        invalidReason(" \t\n ");
        invalidReason("\u00a0\u202f\ufeff");
        equal("Courses", WidgetReason.required("  Courses  "));
        equal("Électricité du foyer", WidgetReason.required("\u00a0Électricité du foyer\u00a0"));
        equal("Deux  espaces", WidgetReason.required("Deux  espaces"));
        equal("x".repeat(80), WidgetReason.required("x".repeat(80)));
        invalidReason("x".repeat(81));
        String emoji = "\uD83C\uDF3F";
        equal(emoji.repeat(40), WidgetReason.required(emoji.repeat(40)));
        invalidReason(emoji.repeat(41));

        equal("", WidgetReason.comment(null));
        equal("", WidgetReason.comment(" \t\n\u00a0 "));
        equal("Une précision\nà garder", WidgetReason.comment("  Une précision\nà garder  "));
        equal("x".repeat(2000), WidgetReason.comment("x".repeat(2000)));
        invalidComment("x".repeat(2001));
        equal(emoji.repeat(1000), WidgetReason.comment(emoji.repeat(1000)));
        invalidComment(emoji.repeat(1001));

        equal("Facture maison", WidgetReason.submitted(null, "facture"));
        equal("Dépense du budget", WidgetReason.submitted(null, "budget"));
        equal("Ancien motif", WidgetReason.submitted("Ancien motif", "facture"));
        equal("", WidgetReason.submittedComment(null));
        equal("Note figée", WidgetReason.submittedComment("Note figée"));

        // The serialized identity must retain exactly the same six items for pre-comment operations.
        long cents = 1234L, timestamp = 1796986800000L;
        List<Object> legacy = Arrays.asList("facture", "Jason", cents, "Facture maison", timestamp, "2026-12");
        equal(legacy, WidgetReason.identityFields("facture", "Jason", cents, "Facture maison", timestamp, "2026-12", null));
        equal(legacy, WidgetReason.identityFields("facture", "Jason", cents, "Facture maison", timestamp, "2026-12", ""));
        equal(legacy, WidgetReason.identityFields("facture", "Jason", cents, "Facture maison", timestamp, "2026-12", " \u00a0 "));
        List<Object> withComment = WidgetReason.identityFields("facture", "Jason", cents, "Facture maison", timestamp, "2026-12", "  Note figée  ");
        equal(7, withComment.size());
        equal(legacy, withComment.subList(0, 6));
        equal("Note figée", withComment.get(6));
        equal(false, withComment.equals(WidgetReason.identityFields("facture", "Jason", cents, "Facture maison", timestamp, "2026-12", "Autre note")));
        equal(withComment, WidgetReason.identityFields("facture", "Jason", cents, "Facture maison", timestamp, "2026-12", WidgetReason.submittedComment("Note figée")));
        equal(Arrays.asList("budget", "Aurore", cents, "Dépense du budget", timestamp, "2026-12"),
                WidgetReason.identityFields("budget", "Aurore", cents, WidgetReason.submitted(null, "budget"),
                        timestamp, "2026-12", WidgetReason.submittedComment(null)));
        System.out.println("WidgetReasonTest: " + checks + " checks passed");
    }
}
