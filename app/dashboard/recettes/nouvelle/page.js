'use client'
import { useState, useEffect } from 'react'
import { createClient } from '../../../../lib/supabase'
import { useRouter } from 'next/navigation'

const UNITES_COMPATIBLES = { kg: ['kg','g'], g: ['g','kg'], L: ['L','ml'], ml: ['ml','L'] }

function choixUnitesDe(ing) {
  if (!ing) return []
  if (ing.unite === 'unité' && ing.poids_unitaire_g) return ['unité', 'g']
  return UNITES_COMPATIBLES[ing.unite] || [ing.unite]
}

function convertirVersBase(valeur, uniteSaisie, ing) {
  const v = parseFloat(valeur) || 0
  const uniteBase = ing.unite
  if (!uniteSaisie || uniteSaisie === uniteBase) return v
  if (uniteSaisie === 'g' && uniteBase === 'kg') return v / 1000
  if (uniteSaisie === 'kg' && uniteBase === 'g') return v * 1000
  if (uniteSaisie === 'ml' && uniteBase === 'L') return v / 1000
  if (uniteSaisie === 'L' && uniteBase === 'ml') return v * 1000
  if (uniteSaisie === 'g' && uniteBase === 'unité' && ing.poids_unitaire_g) return v / ing.poids_unitaire_g
  return v
}

export default function NouvelleRecette() {
  const [form, setForm] = useState({ nom: '', prix_vente: '', categorie: '', sous_categorie: '', portions: '', buffer_pourcentage: '5' })
  const [ingredients, setIngredients] = useState([])
  const [lignes, setLignes] = useState([{ ingredient_id: '', grammage: '', unite_saisie: '' }])
  const [orgId, setOrgId] = useState(null)
  const [categoriesExistantes, setCategoriesExistantes] = useState([])
  const [sousCategoriesExistantes, setSousCategoriesExistantes] = useState([])
  const [aideOuverte, setAideOuverte] = useState(false)
  const supabase = createClient()
  const router = useRouter()

  useEffect(() => { init() }, [])

  async function init() {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return router.push('/login')
    const { data: member } = await supabase.from('organization_members').select('organization_id').eq('user_id', user.id).single()
    if (!member) return router.push('/dashboard/restaurant')
    setOrgId(member.organization_id)
    const { data } = await supabase.from('ingredients').select('*').eq('organization_id', member.organization_id).eq('hors_inventaire', false).order('nom')
    setIngredients(data || [])
    const { data: toutesRecettes } = await supabase.from('recettes').select('categorie, sous_categorie').eq('organization_id', member.organization_id)
    setCategoriesExistantes([...new Set((toutesRecettes||[]).map(r => r.categorie).filter(Boolean))])
    setSousCategoriesExistantes([...new Set((toutesRecettes||[]).map(r => r.sous_categorie).filter(Boolean))])

    const extrait = sessionStorage.getItem('recette_photo_extraite')
    if (extrait) {
      sessionStorage.removeItem('recette_photo_extraite')
      try {
        const p = JSON.parse(extrait)
        setForm(f => ({ ...f, nom: p.nom || '', categorie: p.categorie || '', prix_vente: p.prix_vente || '' }))
        const nouvellesLignes = (p.ingredients || []).map(pi => {
          const trouve = (data || []).find(i => i.nom.toLowerCase().trim() === String(pi.nom).toLowerCase().trim())
          return { ingredient_id: trouve?.id || '', grammage: pi.quantite || '', unite_saisie: '', nomExtrait: trouve ? '' : pi.nom }
        })
        if (nouvellesLignes.length) setLignes(nouvellesLignes)
      } catch {}
    }
  }

  function coutBrut() {
    return lignes.reduce((acc, l) => {
      const ing = ingredients.find(i => i.id === l.ingredient_id)
      if (!ing || !l.grammage) return acc
      const qteBase = convertirVersBase(l.grammage, l.unite_saisie || ing.unite, ing)
      const f = (ing.unite === 'g' || ing.unite === 'ml') ? qteBase / 1000 : qteBase
      return acc + (ing.prix_unitaire * f)
    }, 0)
  }

  function poidsTotal() {
    return lignes.reduce((acc, l) => {
      const ing = ingredients.find(i => i.id === l.ingredient_id)
      if (!ing || !l.grammage) return acc
      const uniteUtilisee = l.unite_saisie || ing.unite
      const v = parseFloat(l.grammage) || 0
      return acc + ((uniteUtilisee === 'kg' || uniteUtilisee === 'L') ? v * 1000 : v)
    }, 0)
  }

  async function sauvegarder() {
    if (!form.nom) return
    const { data: recette } = await supabase.from('recettes').insert({ ...form, portions: parseFloat(form.portions) || null, buffer_pourcentage: parseFloat(form.buffer_pourcentage) || 0, organization_id: orgId, prix_vente: parseFloat(form.prix_vente) || null }).select().single()
    const lignesValides = lignes.filter(l => l.ingredient_id && l.grammage)
    if (lignesValides.length > 0) await supabase.from('recette_ingredients').insert(lignesValides.map(l => ({ recette_id: recette.id, ingredient_id: l.ingredient_id, grammage: parseFloat(l.grammage), rendement: 100, unite_saisie: l.unite_saisie || null })))
    router.push('/dashboard/recettes')
  }

  const inp = { width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border)', background: 'transparent', color: 'inherit', fontSize: '14px', boxSizing: 'border-box' }
  const brut = coutBrut()
  const cout = brut * (1 + (parseFloat(form.buffer_pourcentage) || 0) / 100)
  const poids = poidsTotal()
  const fc = form.prix_vente && cout ? ((cout / parseFloat(form.prix_vente)) * 100).toFixed(1) : null

  return (
    <div style={{ maxWidth: '760px' }}>
      <h1 style={{ fontSize: '22px', fontWeight: '700', marginBottom: '4px' }}>Nouvelle recette</h1>
      <p style={{ color: 'var(--muted)', fontSize: '14px', marginBottom: '28px' }}>Créez une fiche recette avec calcul du food cost automatique</p>

      <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: '12px', padding: '20px', marginBottom: '16px' }}>
        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: '12px', marginBottom: '12px' }}>
          <div><label style={{ color: 'var(--muted)', fontSize: '12px', display: 'block', marginBottom: '6px' }}>NOM *</label><input placeholder="Ex: Burger Classic" value={form.nom} onChange={e => setForm({ ...form, nom: e.target.value })} style={inp} /></div>
          <div><label style={{ color: 'var(--muted)', fontSize: '12px', display: 'block', marginBottom: '6px' }}>PRIX DE VENTE ($)</label><input type="number" value={form.prix_vente} onChange={e => setForm({ ...form, prix_vente: e.target.value })} style={inp} /></div>
          <div><label style={{ color: 'var(--muted)', fontSize: '12px', display: 'block', marginBottom: '6px' }}>PORTIONS</label><input type="number" value={form.portions} onChange={e => setForm({ ...form, portions: e.target.value })} style={inp} /></div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
          <div><label style={{ color: 'var(--muted)', fontSize: '12px', display: 'block', marginBottom: '6px' }}>CATÉGORIE</label>
            <input list="categories-list" placeholder="ex: Plats principaux" value={form.categorie} onChange={e => setForm({ ...form, categorie: e.target.value })} style={inp} />
            <datalist id="categories-list">{categoriesExistantes.map(c => <option key={c} value={c} />)}</datalist>
          </div>
          <div><label style={{ color: 'var(--muted)', fontSize: '12px', display: 'block', marginBottom: '6px' }}>SOUS-CATÉGORIE</label>
            <input list="souscategories-list" placeholder="ex: Burgers" value={form.sous_categorie} onChange={e => setForm({ ...form, sous_categorie: e.target.value })} style={inp} />
            <datalist id="souscategories-list">{sousCategoriesExistantes.map(c => <option key={c} value={c} />)}</datalist>
          </div>
        </div>
      </div>

      <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: '12px', padding: '20px', marginBottom: '16px' }}>
        <p style={{ color: 'var(--muted)', fontSize: '12px', marginBottom: '12px', textTransform: 'uppercase', letterSpacing: '1px' }}>Ingrédients</p>
        <div style={{ display: 'grid', gridTemplateColumns: '3fr 1fr 1fr 1fr 40px', gap: '10px', marginBottom: '6px', padding: '0 12px' }}>
          <span style={{ color: 'var(--muted)', fontSize: '11px', textTransform: 'uppercase' }}>Ingrédient</span>
          <span style={{ color: 'var(--muted)', fontSize: '11px', textTransform: 'uppercase' }}>Quantité</span>
          <span style={{ color: 'var(--muted)', fontSize: '11px', textTransform: 'uppercase' }}>Unité</span>
          <span style={{ color: 'var(--muted)', fontSize: '11px', textTransform: 'uppercase' }}>Coût</span>
          <span></span>
        </div>
        {lignes.map((l, i) => {
          const ing = ingredients.find(x => x.id === l.ingredient_id)
          const choixUnites = ing ? choixUnitesDe(ing) : []
          const coutLigne = (() => {
            if (!ing || !l.grammage) return null
            const qteBase = convertirVersBase(l.grammage, l.unite_saisie || ing.unite, ing)
            const f = (ing.unite === 'g' || ing.unite === 'ml') ? qteBase / 1000 : qteBase
            return ing.prix_unitaire * f
          })()
          return (
          <div key={i} style={{ marginBottom: '10px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '3fr 1fr 1fr 1fr 40px', gap: '10px', alignItems: 'center' }}>
            <select value={l.ingredient_id} onChange={e => { const n = [...lignes]; n[i].ingredient_id = e.target.value; n[i].unite_saisie = ''; setLignes(n) }} style={inp}>
              <option value="">Choisir...</option>
              {ingredients.map(o => <option key={o.id} value={o.id}>{o.nom} ({o.unite})</option>)}
            </select>
            <input type="number" placeholder="Quantité" value={l.grammage} onChange={e => { const n = [...lignes]; n[i].grammage = e.target.value; setLignes(n) }} style={inp} />
            {choixUnites.length > 1 ? (
              <select value={l.unite_saisie || ing.unite} onChange={e => { const n = [...lignes]; n[i].unite_saisie = e.target.value; setLignes(n) }} style={inp}>
                {choixUnites.map(u => <option key={u} value={u}>{u}</option>)}
              </select>
            ) : <span style={{ fontSize: '13px', color: 'var(--muted)', textAlign: 'center' }}>{ing ? ing.unite : '—'}</span>}
            <span style={{ fontSize: '14px', color: '#00C2FF', textAlign: 'center' }}>{coutLigne != null ? coutLigne.toFixed(2)+'$' : '—'}</span>
            <button onClick={() => setLignes(lignes.filter((_, j) => j !== i))} style={{ background: 'none', border: 'none', color: '#FF4D6D', cursor: 'pointer', fontSize: '20px' }}>×</button>
          </div>
          {ing && <p style={{ fontSize:'11px', color:'var(--muted)', margin:'4px 0 0' }}>{ing.fournisseur || 'Sans fournisseur'}</p>}
          {l.nomExtrait && <p style={{ fontSize:'11px', color:'#F5A623', margin:'4px 0 0' }}>⚠️ "{l.nomExtrait}" extrait de la photo n'a pas été trouvé dans tes ingrédients — choisis-en un manuellement</p>}
          </div>
        )})}
        <button onClick={() => setLignes([...lignes, { ingredient_id: '', grammage: '', unite_saisie: '' }])} style={{ padding: '7px 16px', borderRadius: '8px', background: 'transparent', border: '1px solid var(--border)', color: 'var(--muted)', cursor: 'pointer', fontSize: '13px' }}>+ Ajouter ingrédient</button>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '18px', paddingTop: '16px', borderTop: '1px solid var(--border)', position: 'relative' }}>
          <label style={{ color: 'var(--muted)', fontSize: '12px' }}>Rendement recette (%)</label>
          <input type="number" value={form.buffer_pourcentage} onChange={e => setForm({ ...form, buffer_pourcentage: e.target.value })} style={{ ...inp, width: '80px' }} />
          <button onClick={() => setAideOuverte(!aideOuverte)} style={{ cursor: 'pointer', color: 'var(--muted)', fontSize: '13px', border: '1px solid var(--border)', borderRadius: '50%', width: '18px', height: '18px', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'transparent' }}>?</button>
          {aideOuverte && (
            <div style={{ position: 'absolute', top: '100%', left: 0, marginTop: '8px', zIndex: 50, background: 'var(--card)', border: '1px solid var(--border)', borderRadius: '8px', padding: '12px 14px', maxWidth: '320px', boxShadow: '0 4px 16px rgba(0,0,0,0.3)' }}>
              <p style={{ fontSize: '12px', color: 'var(--muted)', margin: 0 }}>Coussin de sécurité appliqué au coût total de la recette (pertes de préparation, arrondis, variations). Ex: 5% ajoute 5% au coût matière calculé.</p>
              <button onClick={() => setAideOuverte(false)} style={{ marginTop: '8px', fontSize: '12px', color: '#00C2FF', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>Fermer</button>
            </div>
          )}
        </div>
      </div>

      {cout > 0 && (
        <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: '12px', padding: '16px 20px', marginBottom: '16px', display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: '16px', textAlign: 'center' }}>
          <div><div style={{ color: 'var(--muted)', fontSize: '12px', marginBottom: '4px' }}>COÛT MATIÈRE RÉEL</div><div style={{ fontWeight: '700', fontSize: '20px', color: '#00C2FF' }}>{cout.toFixed(2)}$</div></div>
          <div><div style={{ color: 'var(--muted)', fontSize: '12px', marginBottom: '4px' }}>PRIX DE VENTE</div><div style={{ fontWeight: '700', fontSize: '20px' }}>{form.prix_vente ? `${parseFloat(form.prix_vente).toFixed(2)}$` : '—'}</div></div>
          <div><div style={{ color: 'var(--muted)', fontSize: '12px', marginBottom: '4px' }}>FOOD COST</div><div style={{ fontWeight: '700', fontSize: '20px', color: fc ? (fc <= 30 ? '#00E5A0' : fc <= 35 ? '#F5A623' : '#FF4D6D') : 'var(--muted)' }}>{fc ? `${fc}%` : '—'}</div></div>
          <div><div style={{ color: 'var(--muted)', fontSize: '12px', marginBottom: '4px' }}>POIDS TOTAL</div><div style={{ fontWeight: '700', fontSize: '20px' }}>{poids > 0 ? `${poids.toFixed(0)}g${form.portions ? ' · '+(poids/parseFloat(form.portions)).toFixed(0)+'g/portion' : ''}` : '—'}</div></div>
        </div>
      )}

      <button onClick={sauvegarder} disabled={!form.nom} style={{ width: '100%', padding: '12px', borderRadius: '8px', background: form.nom ? '#00C2FF' : 'var(--border)', color: form.nom ? '#0A0F1E' : 'var(--muted)', fontWeight: '700', border: 'none', cursor: form.nom ? 'pointer' : 'default' }}>
        Sauvegarder la recette
      </button>
    </div>
  )
}
