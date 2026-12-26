// Читает метки из ссылки: ?cel=start|grow|change и ?promo=КОД.
export function readEntry(search='') {
  const params=new URLSearchParams(search);
  const mode=params.get('cel'),promo=String(params.get('promo')||'').trim().toUpperCase();
  return {
    mode:['start','grow','change'].includes(mode)?mode:'',
    promo:/^[A-Z0-9_-]{2,30}$/u.test(promo)?promo:''
  };
}
