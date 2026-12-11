package fr.creaturenoire.adeux;

public final class WidgetReasonTest {
    private static int checks;
    private static void equal(Object expected, Object actual) {
        checks++;
        if (!expected.equals(actual)) throw new AssertionError(expected + " != " + actual);
    }
    private static void tooLong(String value) {
        checks++;
        try { WidgetReason.clean(value); throw new AssertionError("Accepted reason longer than 80"); }
        catch (IllegalArgumentException expected) {}
    }
    public static void main(String[] args) {
        equal("", WidgetReason.clean(null));
        equal("Courses", WidgetReason.clean("  Courses  "));
        equal("Électricité du foyer", WidgetReason.clean("\tÉlectricité du foyer\n"));
        equal("Deux  espaces", WidgetReason.clean("Deux  espaces"));
        equal("Facture maison", WidgetReason.label("", "facture"));
        equal("Dépense du budget", WidgetReason.label("   ", "budget"));
        equal("Courses", WidgetReason.label(" Courses ", "budget"));
        equal("x".repeat(80), WidgetReason.clean("x".repeat(80)));
        tooLong("x".repeat(81));
        String emoji = "\uD83C\uDF3F";
        equal(emoji.repeat(40), WidgetReason.clean(emoji.repeat(40)));
        tooLong(emoji.repeat(41));
        equal("Facture maison", WidgetReason.submitted(null, "facture"));
        equal("Dépense du budget", WidgetReason.submitted(null, "budget"));
        String snapshot = WidgetReason.label(" Courses ", "budget");
        equal("Courses", WidgetReason.submitted(snapshot, "budget"));
        equal("Courses", WidgetReason.submitted(snapshot, "facture"));
        System.out.println("WidgetReasonTest: " + checks + " checks passed");
    }
}
