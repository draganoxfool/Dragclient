package dev.dragclient.core;

import dev.dragclient.core.cosmetic.CosmeticCatalog;
import dev.dragclient.core.cosmetic.Season;

import org.junit.Test;

import java.util.Calendar;
import java.util.TimeZone;

import static org.junit.Assert.assertEquals;

/** Seasonal drops use their built-in UTC dates. */
public class SeasonalCosmeticsTest {
    private static final String[] THANKSGIVING = {"cape_autumn", "cape_gobbler", "cape_harvestmoon", "hat_pilgrim", "hat_turkey", "aura_leaves"};

    private static long utc(int year, int month, int day, int hour) {
        Calendar c = Calendar.getInstance(TimeZone.getTimeZone("UTC"));
        c.clear();
        c.set(year, month - 1, day, hour, 0);
        return c.getTimeInMillis();
    }

    @Test
    public void thanksgivingIsNovember() {
        Season s = Season.THANKSGIVING;
        assertEquals(false, s.active(utc(2026, 10, 31, 23)));
        assertEquals(true, s.active(utc(2026, 11, 1, 0)));
        assertEquals(true, s.active(utc(2026, 11, 26, 12)));
        assertEquals(true, s.active(utc(2026, 11, 30, 23)));
        assertEquals(false, s.active(utc(2026, 12, 1, 0)));
        assertEquals(true, s.active(utc(2027, 11, 15, 12)));
        assertEquals("Nov 30", s.lastDay());
        assertEquals("NOV ONLY", s.chip());
        for (String id : THANKSGIVING) assertEquals(id, s, CosmeticCatalog.get(id).season());
    }
}
