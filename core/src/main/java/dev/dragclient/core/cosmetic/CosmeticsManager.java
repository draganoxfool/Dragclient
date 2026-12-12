package dev.dragclient.core.cosmetic;

import dev.dragclient.core.DragClient;
import dev.dragclient.core.api.ModelRenderer;
import dev.dragclient.core.config.ConfigManager;
import dev.dragclient.core.cosmetic.cape.CapeCosmetic;
import dev.dragclient.core.cosmetic.cape.CapeTextures;
import dev.dragclient.core.json.Json;
import dev.dragclient.core.util.Log;
import dev.dragclient.core.util.Time;

import java.io.File;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * The local cosmetic loadout. Drag Client cosmetics never leave the machine: your own loadout is
 * shown to you, and other players are seen with their normal skin. Everything here works offline.
 */
public final class CosmeticsManager {
    private final File file;
    private final Entitlements entitlements = new Entitlements();
    private Loadout local = new Loadout();
    private CapeTextures capes;
    private boolean showOwn = true;
    private boolean dirty;
    private long dirtySince;
    private long lastEvict;

    public CosmeticsManager(File dir) {
        this.file = new File(dir, "cosmetics.json");
    }

    /** What the cosmetics menu shows for a slot, the current drop first. */
    public List<Cosmetic> available(CosmeticType type) {
        List<Cosmetic> out = new ArrayList<Cosmetic>();
        List<Cosmetic> rest = new ArrayList<Cosmetic>();
        for (Cosmetic c : CosmeticCatalog.ofType(type)) {
            if (c.season() != null && c.season().active()) out.add(c);
            else rest.add(c);
        }
        out.addAll(rest);
        return out;
    }

    public Entitlements entitlements() { return entitlements; }

    public boolean isSupporter(UUID uuid) { return false; }

    public boolean isMedia(UUID uuid) { return false; }

    public boolean isOwner(UUID uuid) { return false; }

    /** A player is a Drag Client user when it is you; other players are not known offline. */
    public boolean isClientUser(UUID uuid) {
        return uuid != null && uuid.equals(DragClient.get().platform().game().selfUuid());
    }

    // ------------------------------------------------------------------ local loadout

    public Loadout local() { return local; }

    public boolean showOwn() { return showOwn; }

    public void setShowOwn(boolean v) {
        showOwn = v;
        saveNow();
    }

    public void equip(Cosmetic c) {
        local.equip(c);
        changed();
    }

    public void unequip(CosmeticType t) {
        local.unequip(t);
        changed();
    }

    public void toggle(Cosmetic c) {
        if (local.isEquipped(c)) unequip(c.type); else equip(c);
    }

    public void setColor(Cosmetic c, int argb) {
        local.setColor(c, argb);
        changed();
    }

    public void setChroma(Cosmetic c, boolean on) {
        local.setChroma(c, on);
        changed();
    }

    /** Debounced: colour pickers fire on every drag frame. Flushed from {@link #tick}. */
    private void changed() {
        dirty = true;
        dirtySince = Time.millis();
    }

    // ------------------------------------------------------------------ queries

    public Loadout loadoutOf(UUID uuid) {
        if (uuid == null) return null;
        UUID self = DragClient.get().platform().game().selfUuid();
        if (uuid.equals(self)) return showOwn ? local : null;
        return null;
    }

    /** Blocks to raise a player's nametag so it clears their hat or halo. */
    public float nametagLift(UUID uuid) {
        Loadout l = loadoutOf(uuid);
        if (l == null) return 0;
        float px = 0;
        Cosmetic hat = l.cosmetic(CosmeticType.HAT), halo = l.cosmetic(CosmeticType.HALO);
        if (hat != null) px = Math.max(px, hat.headroom());
        if (halo != null) px = Math.max(px, halo.headroom());
        return px / 16f;
    }

    /** Cape texture handle for a player, or -1 for none. */
    public int capeTexture(UUID uuid) {
        Loadout l = loadoutOf(uuid);
        if (l == null) return -1;
        Cosmetic c = l.cosmetic(CosmeticType.CAPE);
        if (!(c instanceof CapeCosmetic)) return -1;
        return capes().get((CapeCosmetic) c, l.color(c));
    }

    public int capeTexture(CapeCosmetic cape, int tint) {
        return capes().get(cape, tint);
    }

    private CapeTextures capes() {
        if (capes == null) capes = new CapeTextures(DragClient.get().platform().textures());
        return capes;
    }

    // ------------------------------------------------------------------ rendering

    /** Called by the platform with the pose at the player's head. */
    public void renderHead(UUID uuid, ModelRenderer mr, CosmeticContext ctx) {
        Loadout l = loadoutOf(uuid);
        if (l == null) return;
        render(l, CosmeticType.HAT, mr, ctx);
        render(l, CosmeticType.HALO, mr, ctx);
        render(l, CosmeticType.BANDANA, mr, ctx);
    }

    /** Called by the platform with the pose at the player's body. */
    public void renderBody(UUID uuid, ModelRenderer mr, CosmeticContext ctx) {
        Loadout l = loadoutOf(uuid);
        if (l == null) return;
        render(l, CosmeticType.WINGS, mr, ctx);
        render(l, CosmeticType.AURA, mr, ctx);
    }

    private void render(Loadout l, CosmeticType type, ModelRenderer mr, CosmeticContext ctx) {
        Cosmetic c = l.cosmetic(type);
        if (c == null) return;
        mr.push();
        mr.scale(1 / 16f, 1 / 16f, 1 / 16f);
        try {
            c.render(mr, ctx, l.color(c));
        } catch (Throwable t) {
            Log.error("Cosmetic " + c.id + " failed to render", t);
        } finally {
            mr.pop();
        }
    }

    // ------------------------------------------------------------------ sync

    public void onWorldJoin() {
    }

    public void tick() {
        long now = Time.millis();
        if (dirty && now - dirtySince > 750) {
            dirty = false;
            saveNow();
        }
        if (capes != null && now - lastEvict > 10_000) {
            capes.evictUnused();
            lastEvict = now;
        }
    }

    // ------------------------------------------------------------------ persistence

    public void load() {
        Map<String, Object> m = ConfigManager.readJson(file);
        if (m == null) {
            // Start new players with something to show off.
            local.equip(CosmeticCatalog.get("cape_aurora"));
            return;
        }
        local = Loadout.fromJson(Json.obj(m, "loadout"));
        showOwn = Json.bool(m, "showOwn", true);
    }

    public void saveNow() {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("loadout", local.toJson());
        m.put("showOwn", showOwn);
        ConfigManager.write(file, Json.pretty(m));
    }
}
