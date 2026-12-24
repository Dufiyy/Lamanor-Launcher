package net.lamanor.skinbridge;

import com.destroystokyo.paper.profile.PlayerProfile;
import com.destroystokyo.paper.profile.ProfileProperty;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import org.bukkit.Bukkit;
import org.bukkit.command.Command;
import org.bukkit.command.CommandSender;
import org.bukkit.configuration.file.FileConfiguration;
import org.bukkit.entity.Player;
import org.bukkit.event.EventHandler;
import org.bukkit.event.Listener;
import org.bukkit.event.player.PlayerJoinEvent;
import org.bukkit.plugin.java.JavaPlugin;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Base64;
import java.util.Map;
import java.util.List;
import java.util.ArrayList;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Applies Mojang-signed Lamanor texture properties to Paper player profiles.
 * The skin PNG is never sent as an arbitrary URL to vanilla clients: the API
 * verifies the active Minecraft account skin, then stores the signed textures property
 * returned by Mojang Session Server (unsigned=false). No third-party signing account is used.
 */
public final class LamanorSkinBridge extends JavaPlugin implements Listener {
    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(5))
            .followRedirects(HttpClient.Redirect.NEVER)
            .build();
    private final Map<String, CacheEntry> cache = new ConcurrentHashMap<>();
    private final AtomicBoolean syncing = new AtomicBoolean(false);
    private String endpoint;
    private int timeoutMillis;
    private long cacheMillis;

    @Override
    public void onEnable() {
        saveDefaultConfig();
        if (!readConfiguration()) {
            Bukkit.getPluginManager().disablePlugin(this);
            return;
        }
        Bukkit.getPluginManager().registerEvents(this, this);
        if (getCommand("lamanorskin") != null) getCommand("lamanorskin").setExecutor(this::onCommand);
        if (!Bukkit.getOnlineMode()) {
            getLogger().warning("Server online-mode=false. Offline UUIDs are not verified Minecraft Java identities; Lamanor skins will not resolve on this server. Enable online-mode or add a separately reviewed trusted-auth integration.");
        }
        long interval = Math.max(5L, getConfig().getLong("syncOnlinePlayersSeconds", 10L)) * 20L;
        Bukkit.getScheduler().runTaskTimer(this, this::syncOnlinePlayers, interval, interval);
        getLogger().info("Lamanor Skin Bridge enabled. API: " + endpoint);
    }

    @Override
    public void onDisable() {
        cache.clear();
    }

    private boolean readConfiguration() {
        FileConfiguration config = getConfig();
        endpoint = config.getString("apiEndpoint", "").trim();
        timeoutMillis = Math.max(2000, Math.min(20000, config.getInt("requestTimeoutMillis", 8000)));
        cacheMillis = Math.max(5L, Math.min(600L, config.getLong("cacheSeconds", 10L))) * 1000L;
        if (!endpoint.startsWith("https://") || !endpoint.endsWith("/api/skin-network")) {
            getLogger().severe("apiEndpoint yapılandırılmamış veya geçersiz. Önce Lamanor Skin Network API adresini config.yml içine yaz.");
            return false;
        }
        return true;
    }

    @EventHandler
    public void onJoin(PlayerJoinEvent event) {
        // A fresh connection needs the profile property even if the same UUID
        // was cached during a previous connection.
        resolveAndApply(event.getPlayer(), true);
    }

    // Runs on the Bukkit main thread. Snapshot player identities here, then do
    // every HTTP request asynchronously; Bukkit player collections are never
    // traversed from an async thread.
    private void syncOnlinePlayers() {
        if (!syncing.compareAndSet(false, true)) return;
        List<OnlineIdentity> snapshot = new ArrayList<>();
        for (Player player : Bukkit.getOnlinePlayers()) {
            snapshot.add(new OnlineIdentity(player.getUniqueId(), player.getName()));
        }
        Bukkit.getScheduler().runTaskAsynchronously(this, () -> {
            try {
                for (OnlineIdentity identity : snapshot) {
                    String cacheKey = identity.uuid().toString().toLowerCase();
                    CacheEntry previous = cache.get(cacheKey);
                    if (previous != null && System.currentTimeMillis() - previous.loadedAt < cacheMillis) continue;
                    try {
                        TextureRecord texture = fetchTexture(identity.uuid(), identity.username());
                        cache.put(cacheKey, new CacheEntry(texture, System.currentTimeMillis()));
                        if (texture == null) continue;
                        boolean changed = previous == null || previous.texture == null
                                || !previous.texture.version().equals(texture.version());
                        if (!changed) continue;
                        Bukkit.getScheduler().runTask(this, () -> {
                            Player online = Bukkit.getPlayer(identity.uuid());
                            if (online != null && online.isOnline()) applyTexture(online, texture);
                        });
                    } catch (Exception exception) {
                        getLogger().warning("Skin lookup failed for " + identity.username() + " (" + identity.uuid() + "): " + safeMessage(exception));
                    }
                }
            } finally {
                syncing.set(false);
            }
        });
    }

    private void resolveAndApply(Player player, boolean force) {
        if (player == null || !player.isOnline()) return;
        final UUID uuid = player.getUniqueId();
        final String username = player.getName();
        final String cacheKey = uuid.toString().toLowerCase();
        CacheEntry cached = cache.get(cacheKey);
        if (!force && cached != null && System.currentTimeMillis() - cached.loadedAt < cacheMillis) return;

        Bukkit.getScheduler().runTaskAsynchronously(this, () -> {
            try {
                TextureRecord texture = fetchTexture(uuid, username);
                cache.put(cacheKey, new CacheEntry(texture, System.currentTimeMillis()));
                if (texture == null) return;
                Bukkit.getScheduler().runTask(this, () -> {
                    Player online = Bukkit.getPlayer(uuid);
                    if (online != null && online.isOnline()) applyTexture(online, texture);
                });
            } catch (Exception exception) {
                getLogger().warning("Skin lookup failed for " + username + " (" + uuid + "): " + safeMessage(exception));
            }
        });
    }

    private TextureRecord fetchTexture(UUID uuid, String username) throws IOException, InterruptedException {
        // UUID-only lookup: a username is not proof of identity on offline-mode servers.
        StringBuilder url = new StringBuilder(endpoint).append("?action=skin.resolve&uuid=")
                .append(URLEncoder.encode(uuid.toString(), StandardCharsets.UTF_8));
        HttpRequest request = HttpRequest.newBuilder(URI.create(url.toString()))
                .timeout(Duration.ofMillis(timeoutMillis))
                .header("Accept", "application/json")
                .header("User-Agent", "LamanorSkinBridge/1.0")
                .GET().build();
        HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        if (response.statusCode() == 404) return null;
        if (response.statusCode() != 200) throw new IOException("HTTP " + response.statusCode());
        JsonObject root = JsonParser.parseString(response.body()).getAsJsonObject();
        if (!root.has("found") || !root.get("found").getAsBoolean()) return null;
        JsonObject skin = root.getAsJsonObject("skin");
        if (skin == null) return null;
        String value = skin.has("textureValue") ? skin.get("textureValue").getAsString() : "";
        String signature = skin.has("textureSignature") ? skin.get("textureSignature").getAsString() : "";
        String version = root.has("version") ? root.get("version").getAsString() : "";
        String model = skin.has("model") ? skin.get("model").getAsString() : "classic";
        if (!root.has("minecraft") || !root.getAsJsonObject("minecraft").has("uuid")
                || !uuid.toString().equalsIgnoreCase(root.getAsJsonObject("minecraft").get("uuid").getAsString())) {
            throw new IOException("API response UUID does not match the authenticated online-mode player");
        }
        if (!isValidSignedTexture(value, signature, uuid)) throw new IOException("API returned an invalid, unsigned, or mismatched Minecraft texture property");
        return new TextureRecord(value, signature, version, model);
    }

    private boolean isValidSignedTexture(String value, String signature, UUID expectedUuid) {
        if (value == null || value.length() < 100 || value.length() > 100000) return false;
        if (signature == null || signature.length() < 40 || signature.length() > 10000) return false;
        try {
            String decoded = new String(Base64.getDecoder().decode(value), StandardCharsets.UTF_8);
            JsonObject root = JsonParser.parseString(decoded).getAsJsonObject();
            String profileId = root.has("profileId") ? root.get("profileId").getAsString() : "";
            String expectedProfileId = expectedUuid.toString().replace("-", "").toLowerCase();
            if (!profileId.replace("-", "").equalsIgnoreCase(expectedProfileId)) return false;
            JsonObject textures = root.getAsJsonObject("textures");
            JsonObject skin = textures == null ? null : textures.getAsJsonObject("SKIN");
            String textureUrl = skin == null || !skin.has("url") ? "" : skin.get("url").getAsString();
            return textureUrl.matches("https://textures\\.minecraft\\.net/texture/[a-fA-F0-9]{32,64}");
        } catch (Exception ignored) {
            return false;
        }
    }

    private void applyTexture(Player player, TextureRecord texture) {
        try {
            PlayerProfile profile = player.getPlayerProfile();
            profile.getProperties().removeIf(property -> "textures".equalsIgnoreCase(property.getName()));
            profile.setProperty(new ProfileProperty("textures", texture.value(), texture.signature()));
            // Paper re-registers this player to every client currently tracking them.
            // The Mojang signature is preserved, so ordinary vanilla clients accept it.
            player.setPlayerProfile(profile);
        } catch (Exception exception) {
            getLogger().warning("Could not apply Lamanor skin to " + player.getName() + ": " + safeMessage(exception));
        }
    }

    private boolean onCommand(CommandSender sender, Command command, String label, String[] args) {
        if (args.length == 0) {
            sender.sendMessage("§6Lamanor Skin Bridge §7- /" + label + " reload | refresh [player]");
            return true;
        }
        if (!sender.hasPermission("lamanorskin.admin")) {
            sender.sendMessage("§cBu komut için yetkin yok.");
            return true;
        }
        if (args[0].equalsIgnoreCase("reload")) {
            reloadConfig();
            if (!readConfiguration()) {
                sender.sendMessage("§cAPI adresi geçersiz; eklenti devre dışı bırakılıyor.");
                Bukkit.getPluginManager().disablePlugin(this);
                return true;
            }
            cache.clear();
            sender.sendMessage("§aLamanor Skin Bridge ayarları yenilendi.");
            syncOnlinePlayers();
            return true;
        }
        if (args[0].equalsIgnoreCase("refresh")) {
            Player target = args.length >= 2 ? Bukkit.getPlayerExact(args[1]) : (sender instanceof Player player ? player : null);
            if (target == null) {
                sender.sendMessage("§cKullanım: /" + label + " refresh <oyuncu>");
                return true;
            }
            cache.remove(target.getUniqueId().toString().toLowerCase());
            resolveAndApply(target, true);
            sender.sendMessage("§a" + target.getName() + " için skin yenileme isteği gönderildi.");
            return true;
        }
        sender.sendMessage("§cBilinmeyen alt komut. /" + label + " reload | refresh [player]");
        return true;
    }

    private String safeMessage(Exception exception) {
        String text = exception.getMessage();
        if (text == null) return exception.getClass().getSimpleName();
        return text.replaceAll("[\\r\\n\\t]", " ").substring(0, Math.min(180, text.length()));
    }

    private record OnlineIdentity(UUID uuid, String username) {}
    private record TextureRecord(String value, String signature, String version, String model) {}
    private record CacheEntry(TextureRecord texture, long loadedAt) {}
}
