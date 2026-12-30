'use client'
import { useState, useEffect } from 'react'
import { createClient } from '../../../../lib/supabase'
import { useRouter, useParams } from 'next/navigation'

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

export default function DetailRecette() {
  const [form, setForm] = useState({ nom: '', prix_vente: '', categorie: '', sous_categorie: '', portions: '', buffer_pourcentage: '5' })
  const [ingredients, setIngredients] = useState([])
  const [lignes, setLignes] = useState([])
  const [orgId, setOrgId] = useState(null)
  const [loading, setLoading] = useState(true)
  const [categoriesExistantes, setCategoriesExistantes] = useState([])
  const [sousCategoriesExistantes, setSousCategoriesExistantes] = useState([])
  const [coutInitial, setCoutInitial] = useState(null)
  const [margeInitiale, setMargeInitiale] = useState(null)
  const [confirmChangement, setConfirmChangement] = useState(null)
  const [aideOuverte, setAideOuverte] = useState(false)
  const supabase = createClient()
  const router = useRouter()
  const params = useParams()

  useEffect(() => { init() }, [])

  async function init() {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return router.push('/login')
    const { data: member } = await supabase.from('organization_members').select('organization_id').eq('user_id', user.id).single()
    if (!member) return router.push('/dashboard/restaurant')
    setOrgId(member.organization_id)
    const { data: allIng } = await supabase.from('ingredients').select('*').eq('organization_id', member.organization_id).eq('archived', false).eq('hors_inventaire', false).order('nom')
    setIngredients(allIng || [])
    const { data: recette } = await supabase.from('recettes').select('*, recette_ingredients(id, ingredient_id, grammage, unite_saisie)').eq('id', params.id).single()
    if (!recette) return router.push('/dashboard/recettes')
    const buffer = recette.buffer_pourcentage ?? 5
    setForm({ nom: recette.nom, prix_vente: recette.prix_vente || '', categorie: recette.categorie || '', sous_categorie: recette.sous_categorie || '', portions: recette.portions || '', buffer_pourcentage: String(buffer) })
    const lignesInit = (recette.recette_ingredients || []).map(ri => ({ ingredient_id: ri.ingredient_id, grammage: ri.grammage, unite_saisie: ri.unite_saisie || '' }))
    setLignes(lignesInit)
    const { data: toutesRecettes } = await supabase.from('recettes').select('categorie, sous_categorie').eq('organization_id', member.organization_id)
    setCategoriesExistantes([...new Set((toutesRecettes||[]).map(r => r.categorie).filter(Boolean))])
    setSousCategoriesExistantes([...new Set((toutesRecettes||[]).map(r => r.sous_categorie).filter(Boolean))])
    const brutDep = calculerCoutBrut(lignesInit, allIng || [])
    const coutDep = brutDep * (1 + buffer / 100)
    setCoutInitial(coutDep)
    setMargeInitiale(recette.prix_vente ? recette.prix_vente - coutDep : null)
    setLoading(false)
  }

  function meilleurPrix(ing) {
    if (!ing?.ingredient_base) return null
    const groupe = ingredients.filter(i => i.ingredient_base === ing.ingredient_base)
    const moins_cher = groupe.reduce((min, i) => parseFloat(i.prix_unitaire) < parseFloat(min.prix_unitaire) ? i : min, ing)
    return moins_cher.id !== ing.id ? moins_cher : null
  }

  function calculerCoutBrut(lignesAUtiliser, ingredientsAUtiliser) {
    return lignesAUtiliser.reduce((acc, l) => {
      const ing = ingredientsAUtiliser.find(i => i.id === l.ingredient_id)
      if (!ing || !l.grammage) return acc
      const qteBase = convertirVersBase(l.grammage, l.unite_saisie || ing.unite, ing)
      const f = (ing.unite === 'g' || ing.unite === 'ml') ? qteBase / 1000 : qteBase
      return acc + (ing.prix_unitaire * f)
    }, 0)
  }

  function coutBrutActuel() { return calculerCoutBrut(lignes, ingredients) }
  function coutTotal() { return coutBrutActuel() * (1 + (parseFloat(form.buffer_pourcentage) || 0) / 100) }
  function poidsTotal() {
    return lignes.reduce((acc, l) => {
      const ing = ingredients.find(i => i.id === l.ingredient_id)
      if (!ing || !l.grammage) return acc
      const uniteUtilisee = l.unite_saisie || ing.unite
      const v = parseFloat(l.grammage) || 0
      return acc + ((uniteUtilisee === 'kg' || uniteUtilisee === 'L') ? v * 1000 : v)
    }, 0)
  }

  async function demarrerSauvegarde() {
    if (!form.nom) return
    const coutActuel = coutTotal()
    const margeActuelle = form.prix_vente ? parseFloat(form.prix_vente) - coutActuel : null
    const margeAChange = coutInitial != null && (Math.abs(coutActuel - coutInitial) > 0.01 || (margeInitiale != null && margeActuelle != null && Math.abs(margeActuelle - margeInitiale) > 0.01))
    if (margeAChange) {
      setConfirmChangement({ ancienCout: coutInitial, ancienneMarge: margeInitiale, nouveauCout: coutActuel, nouvelleMarge: margeActuelle })
    } else {
      await sauvegarderReel()
    }
  }

  async function sauvegarderReel(choix) {
    const donnees = { ...form, prix_vente: parseFloat(form.prix_vente) || null, portions: parseFloat(form.portions) || null, buffer_pourcentage: parseFloat(form.buffer_pourcentage) || 0 }
    if (choix === 'remplacer' && confirmChangement) {
      await supabase.from('recettes_historique').insert({ recette_id: params.id, cout: confirmChangement.ancienCout, prix_vente: donnees.prix_vente, marge: confirmChangement.ancienneMarge })
    }
    if (choix === 'copie' && confirmChangement) {
      const { data: copie } = await supabase.from('recettes').insert({ ...donnees, organization_id: orgId, nom: form.nom + ' (copie)' }).select().single()
      const lignesValides = lignes.filter(l => l.ingredient_id && l.grammage)
      if (lignesValides.length > 0) await supabase.from('recette_ingredients').insert(lignesValides.map(l => ({ recette_id: copie.id, ingredient_id: l.ingredient_id, grammage: parseFloat(l.grammage), rendement: 100, unite_saisie: l.unite_saisie || null })))
      setConfirmChangement(null)
      router.push('/dashboard/recettes')
      return
    }
    await supabase.from('recettes').update(donnees).eq('id', params.id)
    await supabase.from('recette_ingredients').delete().eq('recette_id', params.id)
    const lignesValides = lignes.filter(l => l.ingredient_id && l.grammage)
    if (lignesValides.length > 0) await supabase.from('recette_ingredients').insert(lignesValides.map(l => ({ recette_id: params.id, ingredient_id: l.ingredient_id, grammage: parseFloat(l.grammage), rendement: 100, unite_saisie: l.unite_saisie || null })))
    setConfirmChangement(null)
    router.push('/dashboard/recettes')
  }

  async function supprimer() {
    if (!window.confirm('Supprimer cette recette ?')) return
    await supabase.from('recette_ingredients').delete().eq('recette_id', params.id)
    await supabase.from('recettes').delete().eq('id', params.id)
    router.push('/dashboard/recettes')
  }

  const inp = { width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border)', background: 'transparent', color: 'inherit', fontSize: '14px', boxSizing: 'border-box' }
  const cout = coutTotal()
  const poids = poidsTotal()
  const fc = form.prix_vente && cout ? ((cout / parseFloat(form.prix_vente)) * 100).toFixed(1) : null

  if (loading) return <p style={{ color: 'var(--muted)' }}>Chargement...</p>

  return (
    <div style={{ maxWidth: '760px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '28px' }}>
        <div>
          <h1 style={{ fontSize: '22px', fontWeight: '700', marginBottom: '4px' }}>{form.nom}</h1>
          <p style={{ color: 'var(--muted)', fontSize: '14px' }}>Modifier la recette</p>
        </div>
        <div style={{ display:'flex', gap:'8px' }}>
          <button onClick={() => router.push('/dashboard/recettes')} style={{ padding: '8px 16px', borderRadius: '8px', background: 'transparent', border: '1px solid var(--border)', color: 'inherit', cursor: 'pointer', fontSize: '13px' }}>← Retour</button>
          <button onClick={supprimer} style={{ padding: '8px 16px', borderRadius: '8px', background: 'transparent', border: '1px solid #FF4D6D', color: '#FF4D6D', cursor: 'pointer', fontSize: '13px' }}>🗑️ Supprimer</button>
        </div>
      </div>

      <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: '12px', padding: '20px', marginBottom: '16px' }}>
        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: '12px', marginBottom: '12px' }}>
          <div><label style={{ color: 'var(--muted)', fontSize: '12px', display: 'block', marginBottom: '6px' }}>NOM *</label><input value={form.nom} onChange={e => setForm({ ...form, nom: e.target.value })} style={inp} /></div>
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
          const alt = ing ? meilleurPrix(ing) : null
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
              {ing && (
                <p style={{ color: 'var(--muted)', fontSize: '12px', marginTop: '4px', marginLeft: '2px' }}>
                  {ing.fournisseur || 'Sans fournisseur'} · {parseFloat(ing.prix_unitaire).toFixed(2)}$/{ing.unite}
                  {alt && <span style={{ color: '#F5A623' }}> · ⚠️ moins cher chez {alt.fournisseur} : {parseFloat(alt.prix_unitaire).toFixed(2)}$/{alt.unite}</span>}
                </p>
              )}
            </div>
          )
        })}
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

      <button onClick={demarrerSauvegarde} disabled={!form.nom} style={{ width: '100%', padding: '12px', borderRadius: '8px', background: form.nom ? '#00C2FF' : 'var(--border)', color: form.nom ? '#0A0F1E' : 'var(--muted)', fontWeight: '700', border: 'none', cursor: form.nom ? 'pointer' : 'default' }}>
        Sauvegarder les modifications
      </button>

      {confirmChangement && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.6)', zIndex:300, display:'flex', alignItems:'center', justifyContent:'center' }}>
          <div style={{ background:'var(--card)', border:'1px solid var(--border)', borderRadius:'12px', padding:'24px', maxWidth:'440px', width:'90%' }}>
            <p style={{ fontWeight:'700', marginBottom:'16px' }}>Le coût/marge de cette recette a changé</p>
            <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'12px', marginBottom:'16px', fontSize:'13px' }}>
              <div>
                <p style={{ color:'var(--muted)', margin:'0 0 4px' }}>Avant</p>
                <p style={{ margin:0 }}>Coût: {confirmChangement.ancienCout.toFixed(2)}$</p>
                <p style={{ margin:0 }}>Marge: {confirmChangement.ancienneMarge!=null?confirmChangement.ancienneMarge.toFixed(2)+'$':'—'}</p>
              </div>
              <div>
                <p style={{ color:'var(--muted)', margin:'0 0 4px' }}>Maintenant</p>
                <p style={{ margin:0 }}>Coût: {confirmChangement.nouveauCout.toFixed(2)}$</p>
                <p style={{ margin:0 }}>Marge: {confirmChangement.nouvelleMarge!=null?confirmChangement.nouvelleMarge.toFixed(2)+'$':'—'}</p>
              </div>
            </div>
            <div style={{ display:'flex', flexDirection:'column', gap:'8px' }}>
              <button onClick={() => sauvegarderReel('remplacer')} style={{ padding:'10px', borderRadius:'8px', background:'#00C2FF', color:'#0A0F1E', fontWeight:'700', border:'none', cursor:'pointer' }}>Remplacer (garder l'historique)</button>
              <button onClick={() => sauvegarderReel('copie')} style={{ padding:'10px', borderRadius:'8px', background:'transparent', border:'1px solid var(--border)', color:'inherit', cursor:'pointer' }}>Créer une copie séparée</button>
              <button onClick={() => setConfirmChangement(null)} style={{ padding:'10px', borderRadius:'8px', background:'transparent', border:'none', color:'var(--muted)', cursor:'pointer' }}>Annuler</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
