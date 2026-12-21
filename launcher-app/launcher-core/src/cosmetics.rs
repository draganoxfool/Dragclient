use serde_json::{json, Map, Value};

use crate::errors::{CoreError, CoreResult, UNKNOWN};
use crate::paths::Paths;
use crate::util;

/// The launcher shows a small set of the local cosmetic catalogue. Cosmetics are
/// offline only: the loadout lives in <instance>/dragclient/cosmetics.json and is
/// never sent to a server.
pub const CATALOG: [(&str, &str, &str, &str); 5] = [
    ("cape_aurora", "Aurora Borealis", "capes", "CAPE"),
    ("cape_galaxy", "Galaxy", "capes", "CAPE"),
    ("hat_crown", "Royal Crown", "hats", "HAT"),
    ("hat_horns", "Demon Horns", "hats", "HAT"),
    ("wings_angel", "Angel Wings", "wings", "WINGS"),
];

fn file(paths: &Paths) -> std::path::PathBuf {
    paths.client_data().join("cosmetics.json")
}

fn read(paths: &Paths) -> Value {
    let mut data = util::read_json(&file(paths)).unwrap_or(Value::Null);
    if !data.is_object() {
        data = json!({ "loadout": { "equipped": {} } });
    }
    let loadout_ok = data.get("loadout").map(|v| v.is_object()).unwrap_or(false);
    if !loadout_ok {
        data["loadout"] = json!({ "equipped": {} });
    }
    let equipped_ok = data["loadout"].get("equipped").map(|v| v.is_object()).unwrap_or(false);
    if !equipped_ok {
        data["loadout"]["equipped"] = json!({});
    }
    data
}

pub fn list(paths: &Paths) -> Vec<Value> {
    let data = read(paths);
    let equipped = data.pointer("/loadout/equipped").and_then(|v| v.as_object()).cloned().unwrap_or_default();
    CATALOG
        .iter()
        .map(|(id, name, category, kind)| {
            json!({
                "id": id,
                "name": name,
                "category": category,
                "equipped": equipped.get(*kind).and_then(|v| v.as_str()) == Some(*id),
            })
        })
        .collect()
}

pub fn equip(paths: &Paths, id: &str, equipped: bool) -> CoreResult<Vec<Value>> {
    let Some((item_id, _name, _category, kind)) = CATALOG.iter().find(|(item, ..)| *item == id) else {
        return Err(CoreError::new(UNKNOWN, format!("There is no cosmetic called \"{id}\".")));
    };
    let mut data = read(paths);
    let equipped_map: &mut Map<String, Value> = data
        .pointer_mut("/loadout/equipped")
        .and_then(|v| v.as_object_mut())
        .expect("equipped map");
    if equipped {
        equipped_map.insert((*kind).to_string(), Value::String((*item_id).to_string()));
    } else if equipped_map.get(*kind).and_then(|v| v.as_str()) == Some(*item_id) {
        equipped_map.remove(*kind);
    }
    util::write_json_atomic(&file(paths), &data).map_err(|error| {
        CoreError::new(
            UNKNOWN,
            format!("The cosmetic could not be saved. Close Minecraft and try again. ({error})"),
        )
    })?;
    Ok(list(paths))
}
