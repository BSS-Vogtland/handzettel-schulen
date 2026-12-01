"use client";

import { useState } from "react";
import { money, normalized, type Catalog, type RanzenModel, type RanzenProduct } from "@/lib/ranzen/domain";
import styles from "./ranzen.module.css";

type Props = {
  catalog: Catalog;
  busy: boolean;
  mutate: (operation: unknown) => Promise<unknown>;
};
const lines = (value: string) => value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
const emptyModel = (brandId = ""): RanzenModel => ({ id: "", name: "", brandId, active: false });
const designName = (design: RanzenProduct) => design.design || design.name;

export function ModelAdmin({ catalog, busy, mutate, selected, onOpen }: Props & {
  selected?: RanzenModel;
  onOpen: (id: string) => void;
}) {
  const [brandFilter, setBrandFilter] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [editing, setEditing] = useState<RanzenModel | null>(null);
  const [source, setSource] = useState<string | null>(null);
  const [newBrand, setNewBrand] = useState("");
  const visible = catalog.models.filter(model => (!brandFilter || model.brandId === brandFilter)
    && (!status || model.active === (status === "active")) && normalized(model.name).includes(normalized(query)));

  function edit(model: RanzenModel, copy = false) {
    setSource(copy ? model.id : null);
    setNewBrand("");
    setEditing(copy ? { ...model, id: "", name: model.name.slice(0, 153) + " (Kopie)", active: false } : model);
  }

  return <section className={styles.panel} aria-label="Modelle verwalten">
    {!selected && <>
      <h2>Modelle</h2>
      <div className={styles.toolbar}>
        <label>Markenfilter<select value={brandFilter} onChange={event => setBrandFilter(event.target.value)}>
          <option value="">Alle Marken</option>{catalog.brands.map(brand => <option key={brand.id} value={brand.id}>{brand.name}</option>)}
        </select></label>
        <label>Modell suchen<input type="search" value={query} onChange={event => setQuery(event.target.value)} /></label>
        <label>Modellstatus<select value={status} onChange={event => setStatus(event.target.value)}>
          <option value="">Alle</option><option value="active">Aktiv</option><option value="inactive">Inaktiv</option>
        </select></label>
      </div>
      <button type="button" disabled={busy} onClick={() => edit(emptyModel(brandFilter))}>Neues Modell</button>
    </>}
    {editing && <form key={editing.id || source || "new"} className={styles.panel} onSubmit={async event => {
      event.preventDefault();
      const newId = editing.id || crypto.randomUUID();
      const brand = editing.brandId === "new" ? { id: crypto.randomUUID(), name: newBrand, active: false } : undefined;
      const value = { ...editing, id: newId, brandId: brand?.id ?? editing.brandId };
      if (await mutate(source ? { kind: "duplicateModel", id: source, newId, name: editing.name } : { kind: "model", value, newBrand: brand })) {
        setEditing(null);
        onOpen(newId);
      }
    }}>
      <h3>{source ? "Modell duplizieren" : editing.id ? "Modell bearbeiten" : "Neues Modell"}</h3>
      <label>Marke des Modells<select required value={editing.brandId} disabled={!!editing.id || !!source}
        onChange={event => setEditing({ ...editing, brandId: event.target.value })}>
        <option value="">Marke wählen</option>{catalog.brands.map(brand => <option key={brand.id} value={brand.id}>{brand.name}</option>)}
        <option value="new">Neue Marke anlegen</option>
      </select></label>
      {editing.brandId === "new" && <label>Name der neuen Marke<input required maxLength={160} value={newBrand} onChange={event => setNewBrand(event.target.value)} /></label>}
      <label>Modellname<input required maxLength={160} value={editing.name} onChange={event => setEditing({ ...editing, name: event.target.value })} /></label>
      {source ? <p>Die Setvorlage wird übernommen. Die Kopie beginnt inaktiv und ohne Designs.</p> : <>
        <label>Gemeinsame Setvorlage – eine Zeile je Bestandteil<textarea defaultValue={editing.setTemplate?.join("\n")} onChange={event => setEditing({ ...editing, setTemplate: lines(event.target.value) })} /></label>
        <p>Die Vorlage dient neuen Designs als Vorschlag.</p>
        <label className={styles.check}><input type="checkbox" checked={editing.active} onChange={event => setEditing({ ...editing, active: event.target.checked })} />Modell aktiv</label>
      </>}
      <div className={styles.row}><button disabled={busy}>Modell speichern</button><button type="button" disabled={busy} onClick={() => setEditing(null)}>Abbrechen</button></div>
    </form>}
    {!selected && !visible.length && <p>Keine passenden Modelle.</p>}
    <ul className={styles.list}>{(selected ? [selected] : visible).map(model => {
      const brand = catalog.brands.find(item => item.id === model.brandId);
      const count = catalog.products.filter(p => p.kind === "set" && p.modelId === model.id).length;
      return <li key={model.id}>
        <strong>{brand?.name} · {model.name}</strong>
        <p>{model.active ? "Modell aktiv" : "Modell inaktiv"}{!brand?.active && " · Marke inaktiv"} · {count} {count === 1 ? "Design" : "Designs"}</p>
        <div className={styles.row}>
          {!selected && <button type="button" disabled={busy} className={styles.primary} onClick={() => {
            setEditing(null);
            onOpen(model.id);
          }}>Modell öffnen</button>}
          <button type="button" disabled={busy} onClick={() => edit(model)}>Modell bearbeiten</button>
          <button type="button" disabled={busy} onClick={() => edit(model, true)}>Modell duplizieren</button>
          <button type="button" disabled={busy} onClick={() => void mutate({ kind: "active", entity: "model", id: model.id, active: !model.active })}>
            {model.active ? "Modell deaktivieren" : "Modell aktivieren"}
          </button>
        </div>
      </li>;
    })}</ul>
  </section>;
}

export function ModelAssignments({ catalog, model, designs, busy, mutate }: Props & {
  model: RanzenModel;
  designs: RanzenProduct[];
}) {
  const [selection, setSelection] = useState<string[]>([]);
  const [confirmed, setConfirmed] = useState(false);
  const [accessoryId, setAccessoryId] = useState("");
  const accessories = catalog.products.filter(p => p.kind === "accessory");
  const designIds = new Set(designs.map(p => p.id));
  const linked = accessories.filter(p => p.compatibleModelIds.includes(model.id) || p.compatibleVariantIds.some(id => designIds.has(id)));
  const accessory = accessories.find(p => p.id === accessoryId);
  const affected = designs.filter(design => selection.includes(design.id));

  return <>
    <details className={styles.panel}>
      <summary>Setvorlage auf ausgewählte Designs übertragen</summary>
      {model.setTemplate?.length ? <>
        <p>Vorlage: {model.setTemplate.join(", ")}</p>
        <div className={styles.compat}>{designs.map(design => <label key={design.id} className={styles.check}>
          <input type="checkbox" checked={selection.includes(design.id)} onChange={event => {
            setConfirmed(false);
            setSelection(event.target.checked ? [...selection, design.id] : selection.filter(id => id !== design.id));
          }} />{designName(design)}
        </label>)}</div>
        {affected.length > 0 && <>
          <p>Betroffen ({affected.length}): {affected.map(designName).join(", ")}</p>
          <label className={styles.check}><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />
            Setinhalte dieser Designs durch die Modellvorlage ersetzen</label>
          <button type="button" disabled={!confirmed || busy} onClick={async () => {
            if (await mutate({ kind: "applyTemplate", modelId: model.id, designIds: affected.map(design => design.id), confirmed: true })) {
              setSelection([]);
              setConfirmed(false);
            }
          }}>Vorlage übertragen</button>
        </>}
      </> : <p>Zuerst eine gemeinsame Setvorlage im Modell hinterlegen.</p>}
    </details>
    <section className={styles.panel} aria-label="Passendes Zubehör">
      <h3>Passendes Zubehör</h3>
      <p>Zubehör wird separat berechnet.</p>
      {linked.length ? <ul className={styles.list}>{linked.map(item => <li key={item.id}>
        <strong>{item.name}{item.priceCents !== null && " · " + money(item.priceCents)}</strong>
        <p>{item.compatibleModelIds.includes(model.id) ? "Alle Designs" : designs.filter(design => item.compatibleVariantIds.includes(design.id)).map(designName).join(", ")}</p>
        <button type="button" onClick={() => setAccessoryId(item.id)}>Zuordnung bearbeiten</button>
      </li>)}</ul> : <p>Kein Zubehör zugeordnet.</p>}
      <label>Zubehörartikel auswählen<select value={accessoryId} onChange={event => setAccessoryId(event.target.value)}>
        <option value="">Bitte wählen</option>{accessories.map(item => <option key={item.id} value={item.id}>{item.name}{item.sku ? " · " + item.sku : ""}</option>)}
      </select></label>
      {accessory && <AccessoryAssignment key={accessory.id + ":" + accessory.compatibleModelIds.join(",") + ":" + accessory.compatibleVariantIds.join(",")}
        accessory={accessory} modelId={model.id} designs={designs} busy={busy} mutate={mutate} />}
    </section>
  </>;
}

function AccessoryAssignment({ accessory, modelId, designs, busy, mutate }: Pick<Props, "busy" | "mutate"> & {
  accessory: RanzenProduct; modelId: string; designs: RanzenProduct[];
}) {
  const [allDesigns, setAllDesigns] = useState(accessory.compatibleModelIds.includes(modelId));
  const [selected, setSelected] = useState(designs.filter(design => accessory.compatibleVariantIds.includes(design.id)).map(design => design.id));
  const [deactivate, setDeactivate] = useState(false);
  const removesLast = accessory.active && !allDesigns && !selected.length &&
    !accessory.compatibleModelIds.some(id => id !== modelId) &&
    !accessory.compatibleVariantIds.some(id => !designs.some(design => design.id === id));
  return <fieldset className={styles.panel} disabled={busy}>
    <legend>{accessory.name}</legend>
    <label className={styles.check}><input type="checkbox" checked={allDesigns} onChange={event => setAllDesigns(event.target.checked)} />Alle Designs dieses Modells</label>
    {!allDesigns && <div className={styles.compat}>{designs.map(design => <label key={design.id} className={styles.check}>
      <input type="checkbox" checked={selected.includes(design.id)} onChange={event =>
        setSelected(event.target.checked ? [...selected, design.id] : selected.filter(id => id !== design.id))} />{designName(design)}
    </label>)}</div>}
    {removesLast && <label className={styles.check}><input type="checkbox" checked={deactivate} onChange={event => setDeactivate(event.target.checked)} />
      Letzte Zuordnung entfernen und Zubehör deaktivieren</label>}
    <button type="button" disabled={removesLast && !deactivate} onClick={() =>
      void mutate({ kind: "modelAccessory", modelId, accessoryId: accessory.id, allDesigns, designIds: allDesigns ? [] : selected, deactivate: removesLast && deactivate })}>
      Zuordnung speichern
    </button>
  </fieldset>;
}
