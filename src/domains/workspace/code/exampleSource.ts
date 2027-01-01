import type { CodeSymbol } from './graph'
import { demoCode } from './sample.ts'

const declarations: Record<string, string> = {
  Payment: 'export type Payment = { id: string, amount: number }',
  Order: `export interface Order {
  id: string
  status: Status
  payment: Payment
}`,
  submitOrder: `export async function submitOrder(cart: Cart) {
  validateCart(cart)
  const total = getTotal(cart)
  const payment = await chargeCard(total)
  const order = await saveOrder(cart, payment)
  logPayment(payment)
  return order
}`,
  retryOrder: `export function retryOrder(cart: Cart) {
  return submitOrder(applyPromo(cart))
}`,
  cancelOrder: `export async function cancelOrder(order: Order) {
  await refund(order.payment)
  return setStatus(order.id, 'canceled')
}`,
  listOrders: `export function listOrders(ids: string[]) {
  return ids.map(id => findOrder(id))
}`,
  validateCart: `export function validateCart(cart: Cart) {
  if (!cart.items.length || !checkStock(cart)) {
    throw new Error('Cart unavailable')
  }
}`,
  getTotal: `export function getTotal(cart: Cart) {
  const { items, discount } = applyPromo(cart)
  const total = items.reduce(
    (sum, item) => sum + item.price * item.count,
    0,
  )
  return Math.max(0, total - discount)
}`,
  applyPromo: `export function applyPromo(cart: Cart) {
  return { ...cart, discount: cart.promo?.amount ?? 0 }
}`,
  checkStock: `export function checkStock(cart: Cart) {
  return cart.items.every(
    item => item.stock >= item.count,
  )
}`,
  chargeCard: `export async function chargeCard(total: number) {
  const token = await getToken()
  return authorize(token, total)
}`,
  refund: `export function refund(payment: Payment) {
  return authorize(payment.token, -payment.total)
}`,
  getToken: `export function getToken() {
  return gateway.token()
}`,
  authorize: `export function authorize(token: string, total: number) {
  return gateway.authorize({ token, total })
}`,
  saveOrder: `export async function saveOrder(cart: Cart, payment: Payment) {
  const id = await orders.insert({ cart, payment })
  return findOrder(id)
}`,
  logPayment: `export function logPayment(payment: Payment) {
  events.append({
    type: 'payment.completed',
    id: payment.id,
    amount: payment.total,
  })
}`,
  setStatus: `export async function setStatus(id: string, status: Status) {
  await orders.update(id, { status })
  return findOrder(id)
}`,
  findOrder: `export function findOrder(id: string) {
  return orders.get(id)
}`,
  checkoutTest: `async function checkoutTest() {
  assert.ok(await submitOrder(cart))
}`,
  paymentTest: `async function paymentTest() {
  assert.ok(await chargeCard(42))
}`,
  refundTest: `async function refundTest() {
  await cancelOrder(order)
  assert.equal(refund.calls.length, 1)
}`,
  cartTest: `function cartTest() {
  validateCart(cart)
  assert.equal(getTotal(cart), 42)
}`,
  postOrder: `export function postOrder(request: OrderRequest) {
  return submitOrder(request.cart)
}`,
  getOrders: `export function getOrders(request: ListRequest) {
  return listOrders(request.ids)
}`,
  retryJob: `export function retryJob(job: Retry) {
  return retryOrder(job.cart)
}`,
  deleteOrder: `export function deleteOrder(request: CancelRequest) {
  return cancelOrder(request.order)
}`,
}

const symbols = demoCode.files.flatMap((file) => file.symbols)
export function exampleSource(symbol: CodeSymbol) {
  const code = declarations[symbol.name]
  const sites = symbol.calls.flatMap((target) => {
    const name = symbols.find((s) => s.id === target)!.name
    const start = code.indexOf(name + '(')
    return start < 0 ? [] : [{ start, end: start + name.length, target }]
  })
  return { firstLine: symbol.line, code, sites }
}
