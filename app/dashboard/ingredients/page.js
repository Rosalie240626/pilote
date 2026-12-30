'use client'
import { useState, useEffect } from 'react'
import { createClient } from '../../../lib/supabase'

const VIDE = { nom: '', fournisseur: '', categorie: '', unite: 'kg', format_achat: '', prix_achat: '', qte_achetee: '', poids_unitaire_g: '' }
const UNITES = ['kg', 'g', 'L', 'ml', 'unité']
const num = v => (v === '' || v == null ? null : parseFloat(String(v).replace(',', '.')))
const $ = n => (n == null ? '—' : n.toFixed(n < 1 ? 4 : 2) + ' $')

export default function Ingredients() {
  const supabase = createClient()
  const [orgId, setOrgId] = useState(null)
  const [liste, setListe] = useState([])
  const [q, setQ] = useState('')
  const [form, setForm] = useState(null) // null = fermé
  const [msg, setMsg] = useState('')

  useEffect(() => { init() }, [])

  async function init() {
    const { data: { user } } = await supabase.auth.getUser()
    const { data: m } = await supabase.from('organization_members').select('organization_id').eq('user_id', user.id).single()
    if (!m) return
    setOrgId(m.organization_id)
    charger(m.organization_id)
  }
  async function charger(org = orgId) {
    const { data } = await supabase.from('ingredients').select('*').eq('organization_id', org).order('nom')
    setListe(data || [])
  }

  const pu = f => (num(f.prix_achat) && num(f.qte_achetee) ? num(f.prix_achat) / num(f.qte_achetee) : null)

  async function sauver() {
    const p = pu(form)
    if (!form.nom || p == null) return setMsg('Nom, prix d’achat et quantité requis')
    const ligne = {
      nom: form.nom, fournisseur: form.fournisseur, categorie: form.categorie, unite: form.unite,
      format_achat: form.format_achat, prix_achat: num(form.prix_achat), qte_achetee: num(form.qte_achetee),
      poids_unitaire_g: form.unite === 'unité' ? num(form.poids_unitaire_g) : null, prix_unitaire: p,
    }
    const { error } = form.id
      ? await supabase.from('ingredients').update(ligne).eq('id', form.id)
      : await supabase.from('ingredients').insert({ ...ligne, organization_id: orgId })
    if (error) return setMsg(error.message)
    setForm(null); setMsg(''); charger()
  }
  async function etoile(i) {
    await supabase.from('ingredients').update({ prefere: !i.prefere }).eq('id', i.id)
    charger()
  }
  async function supprimer() {
    if (!confirm('Supprimer cet ingrédient ?')) return
    const { error } = await supabase.from('ingredients').delete().eq('id', form.id)
    if (error) return setMsg(error.message)
    setForm(null); charger()
  }

  const vus = liste.filter(i => (i.nom + ' ' + (i.fournisseur || '')).toLowerCase().includes(q.toLowerCase()))
  const inp = { padding: '9px 14px', borderRadius: 20, border: '1px solid var(--border)', background: 'transparent', color: 'inherit', fontSize: 14, width: '100%', boxSizing: 'border-box' }
  const champ = (label, k, props = {}) => (
    <label style={{ display: 'block', fontSize: 12, color: 'var(--muted)' }}>{label}
      <input value={form[k] ?? ''} onChange={e => setForm({ ...form, [k]: e.target.value })} style={{ ...inp, marginTop: 4 }} {...props} />
    </label>
  )

  return (
    <div style={{ maxWidth: 900 }}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 20 }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, flex: 1, margin: 0 }}>Ingrédients <span style={{ color: 'var(--muted)', fontSize: 14 }}>({liste.length})</span></h1>
        <input placeholder="Rechercher…" value={q} onChange={e => setQ(e.target.value)} style={{ ...inp, width: 220 }} />
        <button onClick={() => setForm({ ...VIDE })} style={{ padding: '9px 18px', borderRadius: 20, border: 'none', background: '#00C2FF', color: '#0A0F1E', fontWeight: 700, cursor: 'pointer' }}>+ Ajouter</button>
      </div>

      <div style={{ border: '1px solid var(--border)', borderRadius: 12, overflow: 'hidden' }}>
        {vus.map(i => (
          <div key={i.id} onClick={() => setForm({ ...VIDE, ...i })} style={{ display: 'flex', gap: 12, padding: '11px 16px', borderBottom: '1px solid var(--border)', fontSize: 14, alignItems: 'center', cursor: 'pointer' }}>
            <span onClick={e => { e.stopPropagation(); etoile(i) }} style={{ color: '#FBBF24', width: 18 }}>{i.prefere ? '★' : '☆'}</span>
            <span style={{ flex: 3 }}>{i.nom}</span>
            <span style={{ flex: 2, color: 'var(--muted)' }}>{i.fournisseur || '—'}</span>
            <span style={{ flex: 2, color: 'var(--muted)' }}>{i.format_achat || '—'}</span>
            <span style={{ flex: 2, textAlign: 'right' }}>{$(i.prix_unitaire)} / {i.unite}</span>
          </div>
        ))}
        {!vus.length && <div style={{ padding: 24, color: 'var(--muted)' }}>Aucun ingrédient.</div>}
      </div>

      {form && (
        <div onClick={() => setForm(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', display: 'flex', justifyContent: 'flex-end' }}>
          <div onClick={e => e.stopPropagation()} style={{ width: 380, background: 'var(--card)', padding: 24, display: 'flex', flexDirection: 'column', gap: 12, overflowY: 'auto' }}>
            <h2 style={{ margin: 0, fontSize: 18 }}>{form.id ? 'Modifier' : 'Nouvel ingrédient'}</h2>
            {champ('Nom *', 'nom')}
            {champ('Fournisseur', 'fournisseur')}
            {champ('Catégorie', 'categorie')}
            <label style={{ fontSize: 12, color: 'var(--muted)' }}>Unité de base
              <select value={form.unite} onChange={e => setForm({ ...form, unite: e.target.value })} style={{ ...inp, marginTop: 4 }}>{UNITES.map(u => <option key={u}>{u}</option>)}</select>
            </label>
            {champ('Format d’achat (ex. caisse 5 kg)', 'format_achat')}
            {champ('Prix d’achat ($) *', 'prix_achat', { inputMode: 'decimal' })}
            {champ(`Quantité achetée (en ${form.unite}) *`, 'qte_achetee', { inputMode: 'decimal' })}
            {form.unite === 'unité' && champ('Poids par unité (g)', 'poids_unitaire_g', { inputMode: 'decimal' })}
            <div style={{ fontSize: 13, color: 'var(--muted)' }}>Prix unitaire : <b style={{ color: '#00E5A0' }}>{$(pu(form))}</b> / {form.unite}</div>
            {msg && <div style={{ color: '#F87171', fontSize: 13 }}>{msg}</div>}
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={sauver} style={{ flex: 1, padding: 11, borderRadius: 20, border: 'none', background: '#00C2FF', color: '#0A0F1E', fontWeight: 700, cursor: 'pointer' }}>Enregistrer</button>
              {form.id && <button onClick={supprimer} style={{ padding: '11px 16px', borderRadius: 20, border: '1px solid #F87171', background: 'transparent', color: '#F87171', cursor: 'pointer' }}>Supprimer</button>}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
