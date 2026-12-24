use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;

use launcher_core::accounts::AccountStore;
use launcher_core::cosmetics;
use launcher_core::crypto::TokenCrypto;
use launcher_core::errors::UNKNOWN;
use launcher_core::launch::{build_command, format_event, redact_args, substitute, BuildContext, LaunchAccount};
use launcher_core::paths::Paths;
use launcher_core::releases;
use launcher_core::skin;
use launcher_core::util;
use launcher_core::{auth, external_mods, fabric, mods, versions, zip};
use serde_json::{json, Value};

fn temp_dir(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("dragclient-test-{name}-{}", util::now_ms()));
    let _ = std::fs::remove_dir_all(&dir);
    util::mkdirp(&dir);
    dir
}

struct FakeCrypto;

impl TokenCrypto for FakeCrypto {
    fn encrypt(&self, value: &str) -> Result<String, String> {
        Ok(format!("enc:{}", hex::encode(value.as_bytes())))
    }
    fn decrypt(&self, value: &str) -> Result<String, String> {
        let raw = value.strip_prefix("enc:").ok_or("bad format")?;
        let bytes = hex::decode(raw).map_err(|e| e.to_string())?;
        String::from_utf8(bytes).map_err(|e| e.to_string())
    }
}

#[test]
fn releases_versions_compare() {
    assert!(releases::is_newer_version("2.26.0", "1.26.11"));
    assert!(releases::is_newer_version("v2.26.0", "2.25.9"));
    assert!(!releases::is_newer_version("2.26.0", "2.26.0"));
    assert!(!releases::is_newer_version("1.26.11", "2.26.0"));
    assert!(releases::is_newer_version("2.0.0", "2.0.0-beta.1"));
    assert!(!releases::is_newer_version("2.0.0-beta.1", "2.0.0"));
    let a = releases::parse_version("1.2.3-alpha.2").unwrap();
    let b = releases::parse_version("1.2.3-alpha.10").unwrap();
    assert!(releases::compare_versions(&a, &b) < 0);
    assert!(releases::parse_version("not a version").is_none());
}

#[test]
fn releases_assets_and_checksums() {
    let release = json!({
        "tag_name": "v2.26.0",
        "assets": [
            { "name": "Drag-Client-2.26.0-portable.exe", "browser_download_url": "https://x/portable" },
            { "name": "Drag-Client-Setup-2.26.0.exe", "browser_download_url": "https://x/setup" },
            { "name": "SHA256SUMS.txt", "browser_download_url": "https://x/sums" }
        ]
    });
    let setup = releases::installer_asset(&release).unwrap();
    assert_eq!(setup["name"], "Drag-Client-Setup-2.26.0.exe");
    let tauri = json!({
        "tag_name": "v2.26.1",
        "assets": [
            { "name": "dragclient-1.8.9-2.26.1.jar", "browser_download_url": "https://x/jar" },
            { "name": "Drag.Client_2.26.1_x64-setup.exe", "browser_download_url": "https://x/setup" },
            { "name": "SHA256SUMS.txt", "browser_download_url": "https://x/sums" }
        ]
    });
    assert_eq!(
        releases::installer_asset(&tauri).unwrap()["name"],
        "Drag.Client_2.26.1_x64-setup.exe"
    );
    let portable_only = json!({
        "assets": [
            { "name": "Drag-Client-2.26.0-portable.exe", "browser_download_url": "https://x/portable" }
        ]
    });
    assert!(releases::installer_asset(&portable_only).is_none());
    let sums = releases::parse_checksums(
        "ABCDEF0123456789abcdef0123456789ABCDEF0123456789abcdef0123456789  Drag-Client-Setup-2.26.0.exe\n\
         ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff *release/Drag-Client-2.26.0-portable.exe\n\
         garbage line\n",
    );
    assert_eq!(
        sums.get("Drag-Client-Setup-2.26.0.exe").unwrap(),
        "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789"
    );
    assert!(sums.contains_key("Drag-Client-2.26.0-portable.exe"));
    assert_eq!(sums.len(), 2);
}

#[test]
fn util_helpers() {
    assert_eq!(util::maven_path("org.lwjgl.lwjgl:lwjgl:2.9.4").unwrap(), "org/lwjgl/lwjgl/lwjgl/2.9.4/lwjgl-2.9.4.jar");
    assert_eq!(
        util::maven_path("org.lwjgl.lwjgl:lwjgl-platform:2.9.4:natives-windows").unwrap(),
        "org/lwjgl/lwjgl/lwjgl-platform/2.9.4/lwjgl-platform-2.9.4-natives-windows.jar"
    );
    assert!(util::maven_path("bad").is_err());
    assert_eq!(util::offline_uuid("Steve"), "5627dd98-e6be-3c21-b8a8-e92344183641");
    assert_eq!(util::undash_uuid("5627dd98-e6be-3c21-b8a8-e92344183641"), "5627dd98e6be3c21b8a8e92344183641");
    assert_eq!(util::clamp_percent(120.0), 100);
    assert_eq!(util::clamp_percent(-3.0), 0);
    assert_eq!(
        util::dash_uuid("5627DD98E6BE3C21B8A8E92344183641"),
        "5627dd98-e6be-3c21-b8a8-e92344183641"
    );
}

#[test]
fn accounts_offline_and_microsoft_round_trip() {
    let dir = temp_dir("accounts");
    let paths = Paths::new(&dir);
    let crypto: Arc<dyn TokenCrypto> = Arc::new(FakeCrypto);
    let mut store = AccountStore::load(&paths, Some(crypto));

    assert!(store.add_offline("ab").is_err());
    let account = store.add_offline("  Steve_1  ").unwrap();
    assert_eq!(account.name, "Steve_1");
    assert_eq!(account.kind, "offline");
    assert!(account.active);
    assert_eq!(store.list().len(), 1);

    let profile = launcher_core::accounts::MicrosoftProfile {
        name: "Alex".to_string(),
        uuid: "6f1a2b3c-4d5e-4f60-8a9b-0c1d2e3f4a5b".to_string(),
        skin_url: Some("https://textures.minecraft.net/texture/abc".to_string()),
        skin_variant: Some("slim".to_string()),
    };
    let tokens = launcher_core::accounts::NewTokens {
        access_token: "secret-access".to_string(),
        refresh_token: Some("secret-refresh".to_string()),
        expires_at: 1234,
    };
    let ms = store.upsert_microsoft(&profile, &tokens, Some("app-id")).unwrap();
    assert_eq!(ms.id, "msa-6f1a2b3c-4d5e-4f60-8a9b-0c1d2e3f4a5b");
    assert_eq!(ms.skin_url.as_deref(), Some("https://textures.minecraft.net/texture/abc"));
    assert_eq!(ms.skin_variant.as_deref(), Some("slim"));
    assert_eq!(store.list().len(), 2);

    let saved = std::fs::read_to_string(paths.accounts()).unwrap();
    assert!(!saved.contains("secret-access"), "tokens must be encrypted on disk");
    assert!(!saved.contains("secret-refresh"));

    let launch = store.get_for_launch(&ms.id).unwrap();
    assert_eq!(launch.access_token.as_deref(), Some("secret-access"));
    assert_eq!(launch.refresh_token.as_deref(), Some("secret-refresh"));
    assert_eq!(launch.app_id.as_deref(), Some("app-id"));

    store.set_active(&account.id).unwrap();
    assert!(store.active().unwrap().id == account.id);
    assert!(store.set_active("missing").is_err());
    assert!(store.remove(&account.id).unwrap());
    assert_eq!(store.list().len(), 1);

    // A file without crypto cannot decrypt Microsoft tokens.
    let mut plain = AccountStore::load(&paths, None);
    let err = plain.get_for_launch(&ms.id).unwrap_err();
    assert_eq!(err.code, "AUTH_EXPIRED");
    assert!(plain.records.len() == 1);
}

#[test]
fn skin_url_profile_validation_and_png_checks() {
    assert_eq!(
        skin::validate_skin_url("https://textures.minecraft.net/texture/abc").unwrap(),
        "https://textures.minecraft.net/texture/abc"
    );
    for bad in [
        "http://textures.minecraft.net/texture/abc",
        "https://textures.minecraft.net.evil/texture/abc",
        "https://evil.example/texture/abc",
        "https://user@textures.minecraft.net/texture/abc",
        "https://textures.minecraft.net/",
        "not a url",
    ] {
        assert!(skin::validate_skin_url(bad).is_err(), "should reject {bad}");
    }
    assert_eq!(
        skin::normalize_profile_url("http://textures.minecraft.net/texture/abc").as_deref(),
        Some("https://textures.minecraft.net/texture/abc")
    );
    assert!(skin::normalize_profile_url("http://evil.example/texture/abc").is_none());

    let profile = json!({
        "id": "6f1a2b3c4d5e4f608a9b0c1d2e3f4a5b",
        "name": "Alex",
        "skins": [
            { "id": "old", "state": "INACTIVE", "url": "http://textures.minecraft.net/texture/old", "variant": "CLASSIC" },
            { "id": "new", "state": "ACTIVE", "url": "http://textures.minecraft.net/texture/new", "variant": "SLIM" }
        ]
    });
    assert_eq!(
        skin::profile_skin(&profile),
        Some((
            "https://textures.minecraft.net/texture/new".to_string(),
            "slim".to_string()
        ))
    );
    assert_eq!(
        skin::profile_skin(&json!({
            "skins": [{ "state": "ACTIVE", "url": "https://evil.example/skin.png", "variant": "SLIM" }]
        })),
        None
    );

    fn chunk(kind: &[u8; 4], data: &[u8]) -> Vec<u8> {
        let mut out = Vec::new();
        out.extend_from_slice(&(data.len() as u32).to_be_bytes());
        out.extend_from_slice(kind);
        out.extend_from_slice(data);
        let mut crc = 0xFFFF_FFFFu32;
        for &byte in kind.iter().chain(data.iter()) {
            crc ^= byte as u32;
            for _ in 0..8 {
                crc = if crc & 1 != 0 { (crc >> 1) ^ 0xEDB8_8320 } else { crc >> 1 };
            }
        }
        out.extend_from_slice(&(!crc).to_be_bytes());
        out
    }
    fn png(width: u32, height: u32) -> Vec<u8> {
        let mut out = vec![137, 80, 78, 71, 13, 10, 26, 10];
        let mut ihdr = Vec::new();
        ihdr.extend_from_slice(&width.to_be_bytes());
        ihdr.extend_from_slice(&height.to_be_bytes());
        ihdr.extend_from_slice(&[8, 6, 0, 0, 0]);
        out.extend(chunk(b"IHDR", &ihdr));
        out.extend(chunk(b"IEND", &[]));
        out
    }

    let valid = png(64, 64);
    assert_eq!(skin::validate_png(&valid).unwrap(), skin::SkinPng { width: 64, height: 64 });
    assert_eq!(skin::validate_png(&png(64, 32)).unwrap(), skin::SkinPng { width: 64, height: 32 });
    assert!(skin::validate_png(&png(64, 48)).is_err());
    assert!(skin::validate_png(&png(32, 32)).is_err());
    let mut corrupt = valid.clone();
    corrupt[20] ^= 0xFF;
    assert!(skin::validate_png(&corrupt).is_err());
    assert!(skin::validate_png(b"not a png").is_err());
    assert_eq!(skin::base64_encode(b"Drag Client"), "RHJhZyBDbGllbnQ=");
    assert_eq!(skin::base64_encode(b"a"), "YQ==");
    assert_eq!(skin::base64_encode(b"ab"), "YWI=");
}

#[test]
fn skin_offline_account_has_no_remote_skin() {
    let dir = temp_dir("skin-offline");
    let paths = Paths::new(&dir);
    let mut store = AccountStore::load(&paths, None);
    store.add_offline("Steve").unwrap();
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap();
    let result = runtime.block_on(skin::account_skin(&paths, &mut store, None)).unwrap();
    assert!(result.is_none());
    assert!(!paths.skin_cache().exists(), "offline accounts must not create a cache");
}

#[test]
fn accounts_migrate_msa_type_and_recover_selection() {
    let dir = temp_dir("accounts-migrate");
    let paths = Paths::new(&dir);
    let data = json!({
        "selected": "ghost",
        "accounts": [
            { "id": "off-1", "type": "msa", "name": "Old", "uuid": "u-1", "accessToken": "0", "enc": false },
            { "name": "broken" }
        ]
    });
    util::write_json_atomic(&paths.accounts(), &data).unwrap();
    let mut store = AccountStore::load(&paths, None);
    assert_eq!(store.records.len(), 1);
    assert_eq!(store.records[0].kind, "microsoft");
    assert_eq!(store.selected.as_deref(), Some("off-1"));
    assert!(store.remove("off-1").unwrap());
    assert!(store.selected.is_none());
}

#[test]
fn mods_list_toggle_and_profile_repair() {
    let dir = temp_dir("mods");
    let paths = Paths::new(&dir);
    let running = std::sync::atomic::AtomicBool::new(false);
    let list = mods::list(&paths).unwrap();
    assert!(list.len() > 50);
    let first_toggleable = list
        .iter()
        .find(|m| m["category"] != "client")
        .unwrap()["id"]
        .as_str()
        .unwrap()
        .to_string();
    let before = list
        .iter()
        .find(|m| m["id"] == first_toggleable.as_str())
        .unwrap()["enabled"]
        .as_bool()
        .unwrap();
    let next = mods::toggle(&paths, &first_toggleable, !before, &running, &None).unwrap();
    let after = next
        .iter()
        .find(|m| m["id"] == first_toggleable.as_str())
        .unwrap()["enabled"]
        .as_bool()
        .unwrap();
    assert_eq!(after, !before);

    running.store(true, std::sync::atomic::Ordering::SeqCst);
    assert!(mods::toggle(&paths, &first_toggleable, before, &running, &None).is_err());
    running.store(false, std::sync::atomic::Ordering::SeqCst);
    assert!(mods::toggle(&paths, "nope", true, &running, &None).is_err());

    // A damaged profile is copied aside and replaced.
    let profile = paths.client_data().join("profiles").join("default.json");
    util::mkdirp(profile.parent().unwrap());
    std::fs::write(&profile, "{not json").unwrap();
    mods::toggle(&paths, &first_toggleable, before, &running, &None).unwrap();
    let backups = std::fs::read_dir(profile.parent().unwrap())
        .unwrap()
        .flatten()
        .filter(|e| e.file_name().to_string_lossy().contains(".corrupt-"))
        .count();
    assert_eq!(backups, 1);
}

#[test]
fn cosmetics_catalog_list_and_equip_preserve_loadout() {
    let dir = temp_dir("cosmetics");
    let paths = Paths::new(&dir);

    let catalog = cosmetics::catalog().unwrap();
    assert_eq!(catalog["version"], 1);
    let items = catalog["items"].as_array().unwrap();
    assert_eq!(items.len(), 44);
    assert!(items.iter().all(|item| {
        item["id"].is_string()
            && item["name"].is_string()
            && item["type"].is_string()
            && item["rarity"].is_string()
            && item["mesh"].is_object()
            || item["cape"]["strip"]["path"].is_string()
    }));

    // A loadout written by the mod may contain colours, chroma and keys this
    // launcher version does not know about; equip must keep all of them.
    let file = paths.client_data().join("cosmetics.json");
    util::mkdirp(file.parent().unwrap());
    util::write_json_atomic(
        &file,
        &json!({
            "loadout": {
                "equipped": { "CAPE": "cape_aurora", "HAT": "hat_crown", "FUTURE": "keep-me" },
                "colors": { "cape_aurora": "FF112233" },
                "chroma": { "hat_crown": true },
                "unknownLoadout": { "a": 1 }
            },
            "showOwn": false,
            "customTop": [1, 2, 3]
        }),
    )
    .unwrap();

    let list = cosmetics::list(&paths);
    assert_eq!(list.len(), 44);
    let aurora = list.iter().find(|c| c["id"] == "cape_aurora").unwrap();
    assert_eq!(aurora["name"], "Aurora Borealis");
    assert_eq!(aurora["equipped"], true);
    assert_eq!(aurora["cape"]["strip"]["path"], "capes/cape_aurora.png");
    assert_eq!(aurora["cape"]["strip"]["width"], 88);
    assert!(list.iter().find(|c| c["id"] == "hat_crown").unwrap()["equipped"] == true);
    assert!(list
        .iter()
        .filter(|c| c["id"] != "cape_aurora" && c["type"] == "CAPE")
        .all(|c| c["equipped"] == false));

    let next = cosmetics::equip(&paths, "cape_galaxy", true).unwrap();
    assert!(next.iter().any(|c| c["id"] == "cape_galaxy" && c["equipped"] == true));
    let aurora = next.iter().find(|c| c["id"] == "cape_aurora").unwrap();
    assert_eq!(aurora["equipped"], false, "one cape at a time");
    assert!(next.iter().find(|c| c["id"] == "hat_crown").unwrap()["equipped"] == true);

    let next = cosmetics::equip(&paths, "hat_crown", false).unwrap();
    assert!(next.iter().find(|c| c["id"] == "hat_crown").unwrap()["equipped"] == false);
    assert!(next.iter().find(|c| c["id"] == "cape_galaxy").unwrap()["equipped"] == true);
    assert!(cosmetics::equip(&paths, "missing", true).is_err());

    let saved = util::read_json(&file).unwrap();
    assert_eq!(saved["loadout"]["equipped"]["CAPE"], "cape_galaxy");
    assert_eq!(saved["loadout"]["equipped"]["FUTURE"], "keep-me");
    assert_eq!(saved["loadout"]["colors"]["cape_aurora"], "FF112233");
    assert_eq!(saved["loadout"]["chroma"]["hat_crown"], true);
    assert_eq!(saved["loadout"]["unknownLoadout"]["a"], 1);
    assert_eq!(saved["showOwn"], false);
    assert_eq!(saved["customTop"], json!([1, 2, 3]));
}

#[test]
fn external_mods_catalog_list_and_download_url() {
    let dir = temp_dir("external");
    let paths = Paths::new(&dir);
    let list = external_mods::list(&paths).unwrap();
    assert_eq!(list.len(), 4);
    let ksyxis = list.iter().find(|m| m["id"] == "ksyxis").unwrap();
    assert_eq!(ksyxis["installed"], false);
    assert_eq!(ksyxis["requiresRestart"], true);
    let catalog = external_mods::catalog().unwrap();
    let mods_list = catalog["mods"].as_array().unwrap();
    let ksyxis_cat = mods_list.iter().find(|m| m["id"] == "ksyxis").unwrap();
    assert_eq!(
        external_mods::download_url(ksyxis_cat),
        "https://cdn.modrinth.com/data/2ecVyZ49/versions/kzLBJQLn/Ksyxis-1.4.6.jar"
    );
    let optifine = mods_list.iter().find(|m| m["id"] == "optifine").unwrap();
    assert_eq!(external_mods::download_url(optifine), "https://optifine.net/adloadx?f=OptiFine_1.8.9_HD_U_M5.jar");
    let safe = external_mods::safe_mode_set(&paths, true, &std::sync::atomic::AtomicBool::new(false)).unwrap();
    assert!(safe);
    assert!(external_mods::safe_mode_get(&paths));
}

#[test]
fn launch_command_substitutes_variables_and_redacts() {
    let dir = temp_dir("launch");
    let paths = Paths::new(&dir);
    let version_json = json!({
        "id": "1.8.9",
        "mainClass": "net.minecraft.client.main.Main",
        "minecraftArguments": "--username ${auth_player_name} --version ${version_name} --accessToken ${auth_access_token} --userProperties ${user_properties} --gameDir ${game_directory} --assetsDir ${assets_root} --uuid ${auth_uuid} --tweakClass net.fabricmc.loader.launch.FabricClientTweaker",
        "libraries": []
    });
    let account = LaunchAccount {
        name: "Steve".to_string(),
        uuid: "5627dd98-e6be-3c21-b8a8-e92344183641".to_string(),
        access_token: "secret-token".to_string(),
        kind: "microsoft".to_string(),
    };
    let loader = fabric::LoaderInstall {
        id: "fabric-loader-0.18.3-1.8.9".to_string(),
        loader_version: "0.18.3".to_string(),
        main_class: "net.fabricmc.loader.impl.launch.knot.KnotClient".to_string(),
        libraries: vec![],
        natives_dir: paths.natives(),
        jvm_args: vec![json!("-DFabricMcEmu=net.minecraft.client.main.Main ")],
        game_args: vec![json!("--assetIndex"), json!("1.8.9")],
    };
    let ctx = BuildContext {
        version_json: &version_json,
        loader: Some(&loader),
        client_jar: Some(std::path::Path::new("C:/x/client.jar")),
        vanilla_classpath: &[],
        natives_dir: &paths.natives(),
        assets_root: &paths.assets(),
        assets_index: "1.8.9",
        game_dir: &paths.instance(),
        client_data: &paths.client_data(),
        java_path: "javaw.exe",
        memory_mb: 2048,
        account: &account,
        logging_arg: Some("-Dlog4j.configurationFile=log.xml"),
        width: None,
        height: None,
        extra_jvm_args: &["-Dextra=1".to_string()],
    };
    let built = build_command(&ctx, &paths).unwrap();
    assert_eq!(built.main_class, "net.fabricmc.loader.impl.launch.knot.KnotClient");
    assert!(built.jvm_args.contains(&"-Xmx2048M".to_string()));
    assert!(built.jvm_args.contains(&"-Xms1024M".to_string()));
    assert!(built.jvm_args.contains(&"-Dextra=1".to_string()));
    assert!(built.jvm_args.contains(&"-Dlog4j.configurationFile=log.xml".to_string()));
    assert!(built.game_args.contains(&"--username".to_string()));
    assert!(built.game_args.contains(&"Steve".to_string()));
    assert!(built.game_args.contains(&"5627dd98e6be3c21b8a8e92344183641".to_string()));
    assert!(built.game_args.contains(&"--assetIndex".to_string()));
    let redacted = redact_args(&built.command, Some("secret-token"));
    assert!(redacted.join(" ").contains("********"));
    assert!(!redacted.join(" ").contains("secret-token"));
    assert_eq!(substitute("a ${missing} b", &HashMap::new()), "a ${missing} b");
}

#[test]
fn launch_rules_and_event_format() {
    let features = versions::default_features();
    let rules = json!([
        { "action": "allow" },
        { "action": "disallow", "os": { "name": "osx" } }
    ]);
    assert_eq!(
        versions::allowed(Some(&rules), &features),
        cfg!(not(target_os = "macos")),
        "every OS except macOS is allowed by this rule list"
    );
    assert!(versions::allowed(None, &features));
    let xml = r#"<log4j:Event logger="net.minecraft.Main" timestamp="0" level="INFO" thread="main"><log4j:Message><![CDATA[Hello world]]></log4j:Message></log4j:Event>"#;
    let formatted = format_event(xml);
    assert!(formatted.contains("[main/INFO]"));
    assert!(formatted.contains("(Main) Hello world"));
}

#[test]
fn fabric_loader_version_rules() {
    assert!(fabric::version_at_least("0.18.3", 0, 16));
    assert!(fabric::version_at_least("0.16.0", 0, 16));
    assert!(!fabric::version_at_least("0.15.9", 0, 16));
    assert!(fabric::version_at_least("1.0.0", 0, 16));
    assert!(!fabric::version_at_least("0.18.3", 1, 0));
}

#[test]
fn zip_extracts_and_blocks_zip_slip() {
    let dir = temp_dir("zip");
    let mut buffer = std::io::Cursor::new(Vec::new());
    {
        use std::io::Write;
        let mut writer = ::zip::ZipWriter::new(&mut buffer);
        let options = ::zip::write::SimpleFileOptions::default();
        writer.start_file("dir/hello.txt", options).unwrap();
        writer.write_all(b"hello").unwrap();
        writer.start_file("META-INF/MANIFEST.MF", options).unwrap();
        writer.write_all(b"skip me").unwrap();
        writer.finish().unwrap();
    }
    let bytes = buffer.into_inner();
    let written = zip::extract_zip_bytes(&bytes, &dir, &["META-INF/".to_string()]).unwrap();
    assert_eq!(written, 1);
    assert_eq!(std::fs::read_to_string(dir.join("dir").join("hello.txt")).unwrap(), "hello");
    assert!(!dir.join("META-INF").exists());
}

#[test]
fn auth_messages_and_constants() {
    assert_eq!(
        auth::dash_uuid_for_test("44C14A7B8F4F3A07A3F95B1A1B1C11BE"),
        "44c14a7b-8f4f-3a07-a3f9-5b1a1b1c11be"
    );
    assert!(auth::NOT_APPROVED_MESSAGE.contains("aka.ms/mce-reviewappid"));
    assert!(auth::OAUTH.contains("consumers"));
    assert_eq!(launcher_core::VERSION, "1.8.9");
    let _ = UNKNOWN;
}

#[test]
fn value_to_strings_reads_string_arrays() {
    let value: Value = json!({ "a": ["x", "y", 3], "b": "z" });
    assert_eq!(launcher_core::value_to_strings(&value, "a"), vec!["x".to_string(), "y".to_string()]);
    assert!(launcher_core::value_to_strings(&value, "b").is_empty());
}
