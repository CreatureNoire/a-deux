package fr.creaturenoire.adeux;

import java.time.DateTimeException;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.ZoneId;
import java.util.Locale;

/** Calendar draft for the widget keypad. Partial dates are never silently normalised. */
final class WidgetDate {
    static final int AMOUNT = -1, DAY = 0, MONTH = 1, YEAR = 2;
    final String day, month, year;
    final int part;
    final boolean replacing;

    private WidgetDate(String day, String month, String year, int part, boolean replacing) {
        this.day = day == null ? "" : day;
        this.month = month == null ? "" : month;
        this.year = year == null ? "" : year;
        this.part = part >= AMOUNT && part <= YEAR ? part : AMOUNT;
        this.replacing = replacing;
    }

    static WidgetDate from(LocalDate value) {
        return new WidgetDate(String.format(Locale.ROOT, "%02d", value.getDayOfMonth()),
                String.format(Locale.ROOT, "%02d", value.getMonthValue()),
                String.format(Locale.ROOT, "%04d", value.getYear()), AMOUNT, true);
    }

    static WidgetDate restore(String day, String month, String year, int part, boolean replacing) {
        return new WidgetDate(day, month, year, part, replacing);
    }

    WidgetDate select(int selected) { return new WidgetDate(day, month, year, selected, true); }

    WidgetDate append(char digit) {
        if (part == AMOUNT || digit < '0' || digit > '9') return this;
        String[] fields = { day, month, year };
        int width = part == YEAR ? 4 : 2;
        String existing = replacing ? "" : fields[part];
        if (existing.length() >= width) return this;
        fields[part] = existing + digit;
        boolean complete = fields[part].length() == width;
        int nextPart = complete ? (part == YEAR ? AMOUNT : part + 1) : part;
        return new WidgetDate(fields[0], fields[1], fields[2], nextPart, complete);
    }

    WidgetDate erase() {
        if (part == AMOUNT) return this;
        String[] fields = { day, month, year };
        int edited = part;
        if (replacing) fields[edited] = "";
        else if (!fields[edited].isEmpty())
            fields[edited] = fields[edited].substring(0, fields[edited].length() - 1);
        else if (edited > DAY) {
            edited--;
            if (!fields[edited].isEmpty())
                fields[edited] = fields[edited].substring(0, fields[edited].length() - 1);
        }
        return new WidgetDate(fields[0], fields[1], fields[2], edited, false);
    }

    LocalDate value() {
        if (!day.matches("[0-9]{2}") || !month.matches("[0-9]{2}") || !year.matches("[0-9]{4}"))
            throw invalid();
        try {
            int y = Integer.parseInt(year);
            if (y < 1) throw invalid();
            return LocalDate.of(y, Integer.parseInt(month), Integer.parseInt(day));
        } catch (DateTimeException | NumberFormatException badDate) {
            throw invalid();
        }
    }

    long timestamp(ZoneId zone) {
        // Noon avoids local midnight/DST ambiguity and uses the same local calendar as the site.
        long value = value().atTime(12, 0).atZone(zone).toInstant().toEpochMilli();
        if (value <= 0) throw new DateTimeException("Choisis une date à partir du 01/01/1970.");
        return value;
    }

    String monthKey() { return YearMonth.from(value()).toString(); }

    String display() { return filled(day, 2) + "/" + filled(month, 2) + "/" + filled(year, 4); }

    String hint() {
        if (part == DAY) return "Jour sélectionné : saisis 2 chiffres.";
        if (part == MONTH) return "Mois sélectionné : saisis 2 chiffres.";
        if (part == YEAR) return "Année sélectionnée : saisis 4 chiffres.";
        return "Touche la date pour la modifier, ou saisis le montant.";
    }

    private static String filled(String value, int width) {
        StringBuilder text = new StringBuilder(value);
        while (text.length() < width) text.append('_');
        return text.toString();
    }

    private static DateTimeException invalid() {
        return new DateTimeException("Vérifie la date complète (jj/mm/aaaa).");
    }
}
