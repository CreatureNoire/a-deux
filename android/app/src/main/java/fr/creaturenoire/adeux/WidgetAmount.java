package fr.creaturenoire.adeux;

import java.math.BigDecimal;

final class WidgetAmount {
    private static final long MAX_CENTS = 10_000_000_000L;

    private WidgetAmount() {}

    static String append(String current, char key) {
        if (key == ',') {
            if (current.contains(",")) return current;
            return current.isEmpty() ? "0," : current + ",";
        }
        if (key < '0' || key > '9') return current;
        String next = current.equals("0") ? String.valueOf(key) : current + key;
        if (!next.matches("\\d{1,9}(?:,\\d{0,2})?") || parseCents(next) > MAX_CENTS) return current;
        return next;
    }

    static String erase(String current) {
        return current.isEmpty() ? "" : current.substring(0, current.length() - 1);
    }

    static long cents(String current) {
        if (!current.matches("\\d{1,9}(?:,\\d{0,2})?")) return 0;
        long value = parseCents(current);
        return value <= MAX_CENTS ? value : 0;
    }

    private static long parseCents(String input) {
        return new BigDecimal(input.replace(',', '.')).movePointRight(2).longValueExact();
    }
}
