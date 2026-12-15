package dev.dragclient.core.spotify;

import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

import java.io.File;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

public class SpotifyAuthTest {
    @Rule
    public TemporaryFolder tmp = new TemporaryFolder();

    @Test
    public void pkceMatchesRfcVector() {
        // RFC 7636 Appendix B.
        assertEquals("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
                SpotifyAuth.challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"));
        String verifier = SpotifyAuth.randomToken(64);
        assertTrue(verifier.length() >= 43 && verifier.length() <= 128);
        assertTrue(verifier.matches("[A-Za-z0-9\\-_]+"));
        assertEquals(43, SpotifyAuth.challenge(verifier).length());
    }

    @Test
    public void redirectUriIsLoopbackOnFixedPort() {
        assertEquals("http://127.0.0.1:24816/callback", SpotifyAuth.REDIRECT_URI);
        assertFalse(SpotifyAuth.REDIRECT_URI.contains("localhost"));
    }

    @Test
    public void tokensRoundTripAndClear() {
        File dir = tmp.getRoot();
        SpotifyTokens t = new SpotifyTokens();
        t.accessToken = "access";
        t.refreshToken = "refresh";
        t.expiresAt = 123456789L;
        t.scope = "scope";
        t.save(dir);
        assertTrue(SpotifyTokens.file(dir).isFile());

        SpotifyTokens loaded = SpotifyTokens.load(dir);
        assertTrue(loaded.linked());
        assertEquals("access", loaded.accessToken);
        assertEquals("refresh", loaded.refreshToken);
        assertEquals(123456789L, loaded.expiresAt);
        assertEquals("scope", loaded.scope);

        loaded.clear(dir);
        assertFalse(SpotifyTokens.file(dir).exists());
        assertFalse(SpotifyTokens.load(dir).linked());
    }

    @Test
    public void apiWithoutTokensReportsNotLinked() {
        SpotifyApi api = new SpotifyApi(tmp.getRoot(), "client-id");
        assertFalse(api.linked());
        assertEquals(SpotifyApi.Kind.NOT_LINKED, api.state().kind);
        assertEquals(SpotifyApi.Kind.NOT_LINKED, api.play().kind);
        assertEquals(SpotifyApi.Kind.NOT_LINKED, api.next().kind);
    }

    @Test
    public void playbackStatusNeverNull() {
        assertNotNull(SpotifyPlayback.status(SpotifyPlayback.Status.NO_DEVICE, null).message);
        assertFalse(SpotifyPlayback.status(SpotifyPlayback.Status.NOT_LINKED, "").hasTrack());
    }
}
