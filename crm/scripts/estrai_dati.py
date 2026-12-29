"""Estrae le strutture dal dashboard HTML storico e le converte nel formato del CRM.
Uso: python3 scripts/estrai_dati.py "<file.html>" public/data/strutture.json
"""
import json, sys, collections

def num(v):
    if isinstance(v, bool) or v is None: return None
    if isinstance(v, (int, float)): return v
    try: return float(str(v).replace('.', '').replace(',', '.'))
    except ValueError: return None

def txt(v):
    if v is None: return None
    s = str(v).strip()
    return s or None

src, out = sys.argv[1], sys.argv[2]
line = next(l for l in open(src, encoding='utf8') if l.startswith('const DATA='))
data, _ = json.JSONDecoder().raw_decode(line[line.index('['):])
seen = collections.Counter()
rows = []
for d in data:
    base = f"{d['den']}|{d.get('com') or ''}"
    seen[base] += 1
    key = base if seen[base] == 1 else f"{base}#{seen[base]}"
    pln = d.get('plnum')
    rows.append({
        'legacy_key': key, 'perimetro': txt(d.get('perimetro')), 'regione': txt(d.get('reg')),
        'provincia': txt(d.get('sig')), 'denominazione': d['den'], 'ragione_sociale': txt(d.get('rs')),
        'piva': txt(d.get('piva')), 'comune': txt(d.get('com')), 'regime': txt(d.get('reg2')),
        'regime_cat': txt(d.get('regC')), 'tipo': txt(d.get('tipo')), 'tipo_cat': txt(d.get('tipoC')),
        'specialita': txt(d.get('spec')), 'specialita_tags': d.get('sp') or [],
        'posti_letto': txt(d.get('pl')), 'posti_letto_num': int(pln) if isinstance(pln, (int, float)) else None,
        'sale_operatorie': txt(d.get('so')), 'fatturato': num(d.get('fatt')), 'utile': num(d.get('ut')),
        'ebitda': num(d.get('ebitda')), 'mix': txt(d.get('mix')), 'controllo': txt(d.get('ctrl')),
        'immobile': txt(d.get('imm')), 'tipicita': txt(d.get('tipic')),
        'tier': d.get('tier') if d.get('tier') in ('A', 'B', 'C') else None,
        'motivazione': txt(d.get('mot')), 'fonte': txt(d.get('fonte')), 'note': txt(d.get('note')),
        'msk': txt(d.get('msk')), 'contendibilita': txt(d.get('cont')), 'gruppo': txt(d.get('grp')),
        'ceo': txt(d.get('ceo')), 'pec': txt(d.get('pec')), 'lat': d.get('lat'), 'lon': d.get('lon'),
        '_deal': {'stage': d.get('deal') or 'Qualified',
                  'priority': d.get('prio') if d.get('prio') in ('Alta', 'Media', 'Bassa') else None,
                  'note': txt(d.get('dealnote'))},
    })
json.dump(rows, open(out, 'w', encoding='utf8'), ensure_ascii=False, separators=(',', ':'))
print(len(rows), 'strutture;', sum(1 for r in rows if '#' in r['legacy_key'].split('|')[-1]), 'chiavi duplicate risolte')
