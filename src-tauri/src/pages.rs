use crate::document::{atomic_save, load, PdfError};
use lopdf::{Dictionary, Document, Object, ObjectId};
use std::collections::{HashMap, HashSet};

#[derive(Clone, Debug, serde::Deserialize)]
pub struct PagePlanItem {
    pub source_page: u32,
    pub rotation_degrees: u16,
}

#[derive(Clone, Debug, serde::Deserialize)]
pub struct MergeSource {
    pub path: String,
    pub page_spec: String,
}

pub fn rotate(path: &str, page_number: u32, degrees: u16) -> Result<(), PdfError> {
    let mut doc = load(path)?;
    let id = *doc
        .get_pages()
        .get(&page_number)
        .ok_or(PdfError::MissingPage(page_number))?;
    let page = doc.get_object_mut(id)?.as_dict_mut()?;
    let current = page
        .get(b"Rotate")
        .ok()
        .and_then(|v| v.as_i64().ok())
        .unwrap_or(0);
    page.set("Rotate", ((current + i64::from(degrees)) % 360) as i64);
    atomic_save(&mut doc, path)
}

pub fn delete(path: &str, page_number: u32) -> Result<(), PdfError> {
    let mut doc = load(path)?;
    if !doc.get_pages().contains_key(&page_number) {
        return Err(PdfError::MissingPage(page_number));
    }
    if doc.get_pages().len() <= 1 {
        return Err(PdfError::LastPage);
    }
    doc.delete_pages(&[page_number]);
    atomic_save(&mut doc, path)
}

pub fn apply_plan(path: &str, plan: &[PagePlanItem]) -> Result<(), String> {
    if plan.is_empty() {
        return Err("A PDF must contain at least one page".into());
    }
    if plan.len() > 100_000 {
        return Err("A PDF cannot contain more than 100,000 planned pages".into());
    }
    let mut doc = load(path).map_err(|e| e.to_string())?;
    let pages = doc.get_pages();
    for item in plan {
        if !pages.contains_key(&item.source_page) {
            return Err(format!("Page {} does not exist", item.source_page));
        }
        if !matches!(item.rotation_degrees, 0 | 90 | 180 | 270) {
            return Err("Page rotation must be 0, 90, 180, or 270 degrees".into());
        }
    }
    let source_pages: HashSet<ObjectId> = pages.values().copied().collect();
    let mut out_ids = Vec::with_capacity(plan.len());
    let mut first_occurrence = HashMap::<u32, ObjectId>::new();
    for item in plan {
        let source_id = pages[&item.source_page];
        let target_id = if first_occurrence.contains_key(&item.source_page) {
            let copy_id = doc.new_object_id();
            clone_page_within(&mut doc, source_id, copy_id, &pages, &source_pages)?
        } else {
            first_occurrence.insert(item.source_page, source_id);
            source_id
        };
        let dict = doc
            .get_object_mut(target_id)
            .map_err(|e| e.to_string())?
            .as_dict_mut()
            .map_err(|e| e.to_string())?;
        if item.rotation_degrees == 0 {
            dict.remove(b"Rotate");
        } else {
            dict.set("Rotate", i64::from(item.rotation_degrees));
        }
        out_ids.push(target_id);
    }
    rebuild_page_tree(&mut doc, &out_ids).map_err(|e| e.to_string())?;
    atomic_save(&mut doc, path).map_err(|e| e.to_string())
}

// `rotation_degrees` is an absolute final page rotation in a plan.
#[cfg(test)]
fn page_rotation(doc: &Document, id: ObjectId) -> Result<i64, String> {
    Ok(doc
        .get_dictionary(id)
        .map_err(|e| e.to_string())?
        .get(b"Rotate")
        .ok()
        .and_then(|v| v.as_i64().ok())
        .unwrap_or(0)
        .rem_euclid(360))
}

pub fn insert_pages(
    path: &str,
    source_path: &str,
    selected: &[u32],
    insert_after: u32,
) -> Result<(), String> {
    let mut target = load(path).map_err(|e| e.to_string())?;
    let source = load(source_path).map_err(|e| e.to_string())?;
    let target_pages = target.get_pages();
    if insert_after as usize > target_pages.len() {
        return Err(format!(
            "Insertion position must be between 0 and {}",
            target_pages.len()
        ));
    }
    let source_pages = source.get_pages();
    validate_selection(selected, &source_pages)?;
    if target_pages.len() + selected.len() > 100_000 {
        return Err("A PDF cannot contain more than 100,000 pages".into());
    }
    let mut combined: Vec<ObjectId> = target_pages.values().copied().collect();
    let copied = copy_selected_pages(&source, &mut target, selected, &source_pages)?;
    combined.splice(insert_after as usize..insert_after as usize, copied);
    rebuild_page_tree(&mut target, &combined)?;
    atomic_save(&mut target, path).map_err(|e| e.to_string())
}

pub fn merge_pdfs(sources: &[MergeSource], output_path: &str) -> Result<usize, String> {
    if sources.is_empty() {
        return Err("Choose at least one PDF to merge".into());
    }
    let mut output = Document::with_version("1.7");
    let (pages_root, catalog) = initialize_document(&mut output);
    let mut all_pages = Vec::new();
    for source_spec in sources {
        let source = load(&source_spec.path).map_err(|e| format!("{}: {}", source_spec.path, e))?;
        let pages = source.get_pages();
        let selected =
            crate::printing::parse_page_range(&source_spec.page_spec, pages.len() as u32)?;
        if all_pages.len() + selected.len() > 100_000 {
            return Err("A merged PDF cannot contain more than 100,000 pages".into());
        }
        all_pages.extend(copy_selected_pages(
            &source,
            &mut output,
            &selected,
            &pages,
        )?);
    }
    if all_pages.is_empty() {
        return Err("The selected ranges contain no pages".into());
    }
    output.objects.insert(pages_root, Object::Dictionary(lopdf::dictionary! {"Type" => "Pages", "Kids" => all_pages.iter().copied().map(Object::Reference).collect::<Vec<_>>(), "Count" => all_pages.len() as i64}));
    output.objects.insert(
        catalog,
        Object::Dictionary(lopdf::dictionary! {"Type" => "Catalog", "Pages" => pages_root}),
    );
    output.trailer.set("Root", catalog);
    atomic_save(&mut output, output_path)
        .map_err(|e| format!("Could not write merged PDF: {e}"))?;
    Ok(all_pages.len())
}

pub fn extract_pages(path: &str, output_path: &str, selected: &[u32]) -> Result<usize, String> {
    let source = load(path).map_err(|e| e.to_string())?;
    let pages = source.get_pages();
    validate_selection(selected, &pages)?;
    let mut output = Document::with_version("1.7");
    let (pages_root, catalog) = initialize_document(&mut output);
    let copied = copy_selected_pages(&source, &mut output, selected, &pages)?;
    output.objects.insert(pages_root, Object::Dictionary(lopdf::dictionary! {"Type" => "Pages", "Kids" => copied.iter().copied().map(Object::Reference).collect::<Vec<_>>(), "Count" => copied.len() as i64}));
    output.objects.insert(
        catalog,
        Object::Dictionary(lopdf::dictionary! {"Type" => "Catalog", "Pages" => pages_root}),
    );
    output.trailer.set("Root", catalog);
    atomic_save(&mut output, output_path)
        .map_err(|e| format!("Could not write extracted PDF: {e}"))?;
    Ok(copied.len())
}

fn validate_selection(
    selected: &[u32],
    pages: &std::collections::BTreeMap<u32, ObjectId>,
) -> Result<(), String> {
    if selected.is_empty() {
        return Err("Select at least one page".into());
    }
    if selected.len() > 100_000 {
        return Err("A PDF operation can contain at most 100,000 pages".into());
    }
    for page in selected {
        if !pages.contains_key(page) {
            return Err(format!("Page {page} does not exist"));
        }
    }
    Ok(())
}

fn initialize_document(doc: &mut Document) -> (ObjectId, ObjectId) {
    let pages_root = doc.new_object_id();
    let catalog = doc.new_object_id();
    doc.objects.insert(
        pages_root,
        Object::Dictionary(
            lopdf::dictionary! {"Type" => "Pages", "Kids" => Vec::<Object>::new(), "Count" => 0},
        ),
    );
    doc.objects.insert(
        catalog,
        Object::Dictionary(lopdf::dictionary! {"Type" => "Catalog", "Pages" => pages_root}),
    );
    doc.trailer.set("Root", catalog);
    (pages_root, catalog)
}

fn copy_selected_pages(
    source: &Document,
    target: &mut Document,
    selected: &[u32],
    source_pages: &std::collections::BTreeMap<u32, ObjectId>,
) -> Result<Vec<ObjectId>, String> {
    let page_ids: HashSet<ObjectId> = source_pages.values().copied().collect();
    let mut page_map = HashMap::new();
    for number in selected {
        page_map.insert(source_pages[number], target.new_object_id());
    }
    let mut output = Vec::with_capacity(selected.len());
    for number in selected {
        let source_id = source_pages[number];
        let target_id = page_map[&source_id];
        let mut page_dict = effective_page_dictionary(source, source_id)?;
        page_dict.remove(b"Parent");
        let mut remap = page_map.clone();
        let copied_dict = clone_dictionary(source, target, &page_dict, &mut remap, &page_ids)?;
        target
            .objects
            .insert(target_id, Object::Dictionary(copied_dict));
        output.push(target_id);
    }
    Ok(output)
}

fn clone_page_within(
    doc: &mut Document,
    source_id: ObjectId,
    target_id: ObjectId,
    pages: &std::collections::BTreeMap<u32, ObjectId>,
    page_ids: &HashSet<ObjectId>,
) -> Result<ObjectId, String> {
    let source_copy = doc.clone();
    let mut page_dict = effective_page_dictionary(&source_copy, source_id)?;
    page_dict.remove(b"Parent");
    let page_map: HashMap<ObjectId, ObjectId> = pages.values().map(|id| (*id, *id)).collect();
    let mut remap = page_map;
    remap.insert(source_id, target_id);
    let copied_dict = clone_dictionary(&source_copy, doc, &page_dict, &mut remap, page_ids)?;
    doc.objects
        .insert(target_id, Object::Dictionary(copied_dict));
    Ok(target_id)
}

fn effective_page_dictionary(source: &Document, page_id: ObjectId) -> Result<Dictionary, String> {
    let mut result = source
        .get_dictionary(page_id)
        .map_err(|e| e.to_string())?
        .clone();
    for key in [
        b"Resources" as &[u8],
        b"MediaBox",
        b"CropBox",
        b"Rotate",
        b"BleedBox",
        b"TrimBox",
        b"ArtBox",
    ] {
        if result.get(key).is_ok() {
            continue;
        }
        let mut parent = result
            .get(b"Parent")
            .ok()
            .and_then(|o| o.as_reference().ok());
        let mut visited = HashSet::new();
        while let Some(id) = parent {
            if !visited.insert(id) {
                break;
            }
            let parent_dict = source.get_dictionary(id).map_err(|e| e.to_string())?;
            if let Ok(value) = parent_dict.get(key) {
                result.set(key.to_vec(), value.clone());
                break;
            }
            parent = parent_dict
                .get(b"Parent")
                .ok()
                .and_then(|o| o.as_reference().ok());
        }
    }
    Ok(result)
}

fn clone_dictionary(
    source: &Document,
    target: &mut Document,
    dict: &Dictionary,
    remap: &mut HashMap<ObjectId, ObjectId>,
    source_pages: &HashSet<ObjectId>,
) -> Result<Dictionary, String> {
    let mut out = Dictionary::new();
    for (key, value) in dict.iter() {
        out.set(
            key.clone(),
            clone_object(source, target, value, remap, source_pages)?,
        );
    }
    Ok(out)
}

fn clone_object(
    source: &Document,
    target: &mut Document,
    value: &Object,
    remap: &mut HashMap<ObjectId, ObjectId>,
    source_pages: &HashSet<ObjectId>,
) -> Result<Object, String> {
    Ok(match value {
        Object::Reference(source_id) => {
            if let Some(target_id) = remap.get(source_id) {
                Object::Reference(*target_id)
            } else if source_pages.contains(source_id) {
                Object::Null
            } else {
                let source_object = source
                    .get_object(*source_id)
                    .map_err(|e| e.to_string())?
                    .clone();
                let target_id = target.new_object_id();
                remap.insert(*source_id, target_id);
                target.objects.insert(target_id, Object::Null);
                let cloned = clone_object(source, target, &source_object, remap, source_pages)?;
                target.objects.insert(target_id, cloned);
                Object::Reference(target_id)
            }
        }
        Object::Array(items) => Object::Array(
            items
                .iter()
                .map(|item| clone_object(source, target, item, remap, source_pages))
                .collect::<Result<_, _>>()?,
        ),
        Object::Dictionary(dict) => {
            Object::Dictionary(clone_dictionary(source, target, dict, remap, source_pages)?)
        }
        Object::Stream(stream) => {
            let dict = clone_dictionary(source, target, &stream.dict, remap, source_pages)?;
            let mut copy = stream.clone();
            copy.dict = dict;
            copy.start_position = None;
            Object::Stream(copy)
        }
        other => other.clone(),
    })
}

fn rebuild_page_tree(doc: &mut Document, page_ids: &[ObjectId]) -> Result<(), String> {
    if page_ids.is_empty() {
        return Err("A PDF must contain at least one page".into());
    }
    let root = doc
        .catalog()
        .map_err(|e| e.to_string())?
        .get(b"Pages")
        .map_err(|e| e.to_string())?
        .as_reference()
        .map_err(|e| e.to_string())?;
    let mut rewritten_pages = Vec::with_capacity(page_ids.len());
    for page_id in page_ids {
        let mut page = effective_page_dictionary(doc, *page_id)?;
        page.remove(b"Parent");
        page.set("Parent", root);
        rewritten_pages.push((*page_id, page));
    }
    for (page_id, page) in rewritten_pages {
        doc.objects.insert(page_id, Object::Dictionary(page));
    }
    doc.objects.insert(root, Object::Dictionary(lopdf::dictionary! {"Type" => "Pages", "Kids" => page_ids.iter().copied().map(Object::Reference).collect::<Vec<_>>(), "Count" => page_ids.len() as i64}));
    doc.prune_objects();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use lopdf::{dictionary, Stream};

    fn create_test_pdf(path: &str, count: usize) {
        let mut doc = Document::with_version("1.5");
        let pages_id = doc.new_object_id();
        let mut page_ids = Vec::new();
        for index in 0..count {
            let content_id = doc.add_object(Stream::new(dictionary! {}, Vec::new()));
            let page_id = doc.add_object(dictionary! {"Type" => "Page", "Parent" => pages_id, "Contents" => content_id, "Rotate" => (index as i64 * 90) % 360});
            page_ids.push(Object::Reference(page_id));
        }
        doc.objects.insert(
            pages_id,
            Object::Dictionary(
                dictionary! {"Type" => "Pages", "Kids" => page_ids, "Count" => count as i64, "MediaBox" => vec![0.into(), 0.into(), 595.into(), 842.into()]},
            ),
        );
        let catalog_id = doc.add_object(dictionary! {"Type" => "Catalog", "Pages" => pages_id});
        doc.trailer.set("Root", catalog_id);
        doc.save(path).expect("write test PDF");
    }

    #[test]
    fn page_operations_and_reordering_survive_reopening() {
        let path =
            std::env::temp_dir().join(format!("pdf-editor-pages-test-{}.pdf", std::process::id()));
        let path = path.to_string_lossy().into_owned();
        create_test_pdf(&path, 3);
        apply_plan(
            &path,
            &[
                PagePlanItem {
                    source_page: 3,
                    rotation_degrees: 0,
                },
                PagePlanItem {
                    source_page: 1,
                    rotation_degrees: 90,
                },
                PagePlanItem {
                    source_page: 1,
                    rotation_degrees: 180,
                },
            ],
        )
        .unwrap();
        let reopened = Document::load(&path).unwrap();
        assert_eq!(reopened.get_pages().len(), 3);
        assert_eq!(
            page_rotation(&reopened, reopened.get_pages()[&1]).unwrap(),
            0
        );
        assert_eq!(
            page_rotation(&reopened, reopened.get_pages()[&2]).unwrap(),
            90
        );
        assert_ne!(reopened.get_pages()[&2], reopened.get_pages()[&3]);
        assert!(reopened
            .get_dictionary(reopened.get_pages()[&1])
            .unwrap()
            .get(b"MediaBox")
            .is_ok());
        let _ = std::fs::remove_file(&path);
        let _ = std::fs::remove_file(std::path::Path::new(&path).with_extension("pdf.bak"));
    }

    #[test]
    fn merge_insert_and_extract_keep_requested_page_order() {
        let dir =
            std::env::temp_dir().join(format!("pdf-editor-page-copy-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let a = dir.join("a.pdf");
        let b = dir.join("b.pdf");
        let merged = dir.join("merged.pdf");
        let extracted = dir.join("extract.pdf");
        create_test_pdf(a.to_str().unwrap(), 2);
        create_test_pdf(b.to_str().unwrap(), 3);
        let total = merge_pdfs(
            &[
                MergeSource {
                    path: a.to_string_lossy().into_owned(),
                    page_spec: "2,1".into(),
                },
                MergeSource {
                    path: b.to_string_lossy().into_owned(),
                    page_spec: "3,1".into(),
                },
            ],
            merged.to_str().unwrap(),
        )
        .unwrap();
        assert_eq!(total, 4);
        assert_eq!(Document::load(&merged).unwrap().get_pages().len(), 4);
        extract_pages(
            merged.to_str().unwrap(),
            extracted.to_str().unwrap(),
            &[3, 1],
        )
        .unwrap();
        let extracted_doc = Document::load(&extracted).unwrap();
        let extracted_pages = extracted_doc.get_pages();
        assert_eq!(extracted_pages.len(), 2);
        assert_eq!(
            page_rotation(&extracted_doc, extracted_pages[&1]).unwrap(),
            180
        );
        assert_eq!(
            page_rotation(&extracted_doc, extracted_pages[&2]).unwrap(),
            90
        );
        insert_pages(a.to_str().unwrap(), b.to_str().unwrap(), &[3, 1], 1).unwrap();
        let inserted_doc = Document::load(&a).unwrap();
        let inserted_pages = inserted_doc.get_pages();
        assert_eq!(inserted_pages.len(), 4);
        assert_eq!(
            page_rotation(&inserted_doc, inserted_pages[&2]).unwrap(),
            180
        );
        assert_eq!(page_rotation(&inserted_doc, inserted_pages[&3]).unwrap(), 0);
        let _ = std::fs::remove_dir_all(dir);
    }
}
