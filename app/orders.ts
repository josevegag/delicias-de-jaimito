import menu from './menu.json'

export const phone = '12017573351'
export const locationName = '25 Howe Ave, Passaic, NJ 07055'
export const currency = (amount: number) => '$' + (amount / 100).toFixed(2)
export const commission = 200
export const inventory = menu.flatMap(group => group.options.map(item => ({
  ...item, group: group.name, english: group.en, photo: group.photo,
  title: group.options.length === 1 ? group.name : group.name + ' · ' + item.name
})))
export type Basket = Record<string, number>
export function summary(input: unknown) {
  if (!input || Array.isArray(input) || typeof input !== 'object') throw new Error('Cart required')
  const raw = Object.entries(input)
  if (raw.length > 20) throw new Error('Max 20 different products')
  const lines = raw.sort(([a], [b]) => a.localeCompare(b)).map(([id, qty]) => {
    const item = inventory.find(i => i.id === id)
    if (!item || !Number.isSafeInteger(qty) || qty < 1 || qty > 20) throw new Error('Invalid item')
    return { ...item, qty: Number(qty) }
  })
  return { lines, subtotal: lines.reduce((sum, i) => sum + i.price * i.qty, 0),
    count: lines.reduce((sum, i) => sum + i.qty, 0) }
}
export function requestLink(cart: Basket, delivery: boolean, address: string, note: string) {
  const {lines, subtotal} = summary(cart)
  const clean = (s: string) => s.replace(/[\r\n]+/g,' ').trim().slice(0,150)
  const message = [
    '*Las Delicias de Jaimito · 25 Howe Ave*',
    delivery ? 'Solicitud a domicilio' : 'Solicitud para recoger',
    ...lines.map(i => i.qty + ' × ' + i.title + ' — ' + currency(i.price * i.qty)),
    'Subtotal de comida ' + currency(subtotal),
    delivery && 'Dirección • ' + clean(address),
    note.trim() && 'Nota del cliente • ' + clean(note),
    '*SIN PAGAR · Por confirmar*',
    '¿Me confirman disponibilidad, hora y total con impuestos' + (delivery ? ' y entrega?' : '?')
  ].filter(Boolean).join('\n')
  return 'https://wa.me/' + phone + '?text=' + encodeURIComponent(message)
}
