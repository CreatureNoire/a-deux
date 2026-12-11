package fr.creaturenoire.adeux;
import java.time.*;
import java.util.Locale;
public final class WidgetDateTest {
    private static int checks;
    private static void equal(Object expected, Object actual) {
        checks++;
        if (!expected.equals(actual)) throw new AssertionError(expected + " != " + actual);
    }
    private static void invalid(WidgetDate d) {
        checks++;
        try { d.value(); throw new AssertionError("Accepted invalid " + d.display()); }
        catch (DateTimeException expected) {}
    }
    private static WidgetDate typed(String digits) {
        WidgetDate d = WidgetDate.from(LocalDate.of(2026,12,11)).select(WidgetDate.DAY);
        for(char key:digits.toCharArray()) d=d.append(key);
        return d;
    }
    public static void main(String[] args) {
        ZoneId paris=ZoneId.of("Europe/Paris");
        WidgetDate initial=WidgetDate.from(LocalDate.of(2026,12,11));
        equal("11/12/2026",initial.display());
        equal(WidgetDate.AMOUNT,initial.part);
        WidgetDate d=initial.select(WidgetDate.DAY).append('0');
        equal("0_/12/2026",d.display());
        equal(WidgetDate.DAY,d.part);
        d=d.append('8');
        equal("08/12/2026",d.display());
        equal(WidgetDate.MONTH,d.part);
        equal(true,d.replacing);
        d=d.append('0').append('9');
        equal("08/09/2026",d.display());
        equal(WidgetDate.YEAR,d.part);
        d=d.append('2').append('0').append('2').append('4');
        equal("08/09/2024",d.display());
        equal(WidgetDate.AMOUNT,d.part);
        equal(LocalDate.of(2024,9,8),d.value());
        equal("2024-09",d.monthKey());
        equal(d,d.append('7'));
        equal(d,d.erase());
        WidgetDate partial=d.select(WidgetDate.YEAR).append('2');
        equal("08/09/2___",partial.display());
        invalid(partial);
        invalid(partial.select(WidgetDate.AMOUNT));
        equal("__/09/2024",d.select(WidgetDate.DAY).erase().display());
        WidgetDate erased=typed("080");
        equal("08/0_/2026",erased.display());
        erased=erased.erase().erase();
        equal("0_/__/2026",erased.display());
        equal(WidgetDate.DAY,erased.part);
        equal(LocalDate.of(2028,2,29),typed("29022028").value());
        equal(LocalDate.of(2000,2,29),typed("29022000").value());
        invalid(typed("29022027"));
        invalid(typed("29021900"));
        invalid(typed("31042026"));
        invalid(typed("00122026"));
        invalid(typed("11002026"));
        invalid(typed("11132026"));
        invalid(typed("11120000"));
        invalid(typed("1112202"));
        equal("2026-11",typed("30112026").monthKey());
        equal("2027-01",typed("01012027").monthKey());
        equal("2026-12",typed("31122026").monthKey());
        for(String digits:new String[]{"31032024","27102024","31122026","01012027"}) {
            WidgetDate selected=typed(digits);
            ZonedDateTime roundtrip=Instant.ofEpochMilli(selected.timestamp(paris)).atZone(paris);
            equal(selected.value(),roundtrip.toLocalDate());
            equal(12,roundtrip.getHour());
        }
        checks++;
        try { typed("31121969").timestamp(paris); throw new AssertionError("Pre-epoch accepted"); }
        catch(DateTimeException expected) {}
        equal(true,typed("01011970").timestamp(paris)>0);
        Locale previous=Locale.getDefault();
        try { Locale.setDefault(Locale.forLanguageTag("ar")); equal("08/09/2024",WidgetDate.from(LocalDate.of(2024,9,8)).display()); }
        finally { Locale.setDefault(previous); }
        WidgetDate selected=d.select(WidgetDate.DAY);
        equal(selected,selected.append(','));
        equal(selected,selected.append('x'));
        System.out.println("PASS "+checks+" date checks");
    }
}
