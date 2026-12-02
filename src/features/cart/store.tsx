import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { User } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'
import { restaurants as staticRestaurants, type Restaurant } from '@/features/catalog/catalog'
export type Address = { street: string; unit: string; zip: string; instructions: string }
export type CartItem = { id: string; restaurant: string; name: string; amount: number; quantity: number; option: string; notes: string }
export type Order = {
  id: string
  clientId?: string | null
  items: CartItem[]
  total: number
  address: Address
  created: number
  shipdayOrderId?: number | null
  shipdayStatus?: string | null
  trackingUrl?: string | null
  courierName?: string | null
  courierPhone?: string | null
}
export type PartnerRestaurant = { id: string; name: string; cuisine: string; description: string; image: string; minutes: string; hours: string; items: { name: string; price: number }[] }
export type RestaurantOrderStage = 'new' | 'preparing' | 'ready' | 'completed' | 'rejected'
export type CourierTripStage = 'offered' | 'to_pickup' | 'picked_up' | 'delivered'
export type CourierProfile = { name: string; phone: string; vehicle: 'Bike / Scooter' | 'Bicycle' | 'Car'; plate: string; verified: boolean }
export type PayoutMethod = { id: string; kind: 'bank' | 'upi'; label: string; detail: string }
export type PayoutRecord = { id: string; role: 'restaurant' | 'courier'; amount: number; method: string; created: number; status: 'Settled' | 'Processing' }
type State = {
  address: Address | null; savedAddresses: Address[]; favorites: string[]; hiddenRestaurants: string[]; cart: CartItem[]; orders: Order[]; onboarded: boolean; notifications: boolean
  restaurantOnline: boolean; restaurantOrderStages: Record<string, RestaurantOrderStage>; partnerRestaurants: PartnerRestaurant[]; customDishes: Record<string, { name: string; price: number }[]>; unavailableDishes: string[]
  courierOnline: boolean; courierTripStages: Record<string, CourierTripStage>; courierProfile: CourierProfile
  payoutMethods: PayoutMethod[]; selectedPayoutId: string; payoutHistory: PayoutRecord[]
}
const initialState: State = {
  address: null, savedAddresses: [], favorites: [], hiddenRestaurants: [], cart: [], orders: [], onboarded: false, notifications: false,
  restaurantOnline: true, restaurantOrderStages: {}, partnerRestaurants: [], customDishes: {}, unavailableDishes: [],
  courierOnline: true, courierTripStages: {},
  courierProfile: { name: 'Alex M.', phone: '+1 (720) 555-0194', vehicle: 'Bike / Scooter', plate: 'CO-4829', verified: true },
  payoutMethods: [
    { id: 'bank-1', kind: 'bank', label: 'Chase Business •••• 4821', detail: 'Bank account · Instant transfer' },
    { id: 'upi-1', kind: 'upi', label: 'ghost.partner@okaxis', detail: 'UPI ID · Zero fee' },
  ],
  selectedPayoutId: 'bank-1',
  payoutHistory: [],
}
const storageKey = 'ghost-couriers:v1'
const clientIdKey = 'ghost-couriers:client-id'

function getClientId(userId?: string | null): string {
  if (userId) return userId
  try {
    const existing = localStorage.getItem(clientIdKey)
    if (existing) return existing
    const id = crypto.randomUUID()
    localStorage.setItem(clientIdKey, id)
    return id
  } catch {
    return 'default-client'
  }
}

const restaurantAddresses: Record<string, { address: string; phone: string }> = {
  'Watercourse Foods': { address: '837 E 17th Ave, Denver, CO 80218', phone: '+13038327313' },
  'City, O’ City': { address: '206 E 13th Ave, Denver, CO 80203', phone: '+13038316443' },
  'Bourbon Grill': { address: '571 E Colfax Ave, Denver, CO 80203', phone: '+13033553821' },
  'Poke Club': { address: '1420 Larimer St, Denver, CO 80202', phone: '+17204293989' },
  'Pit Fiend Barbecue': { address: '2826 Larimer St, Denver, CO 80205', phone: '+17204293989' },
  'Sub Culture': { address: '1300 Pennsylvania St, Denver, CO 80203', phone: '+13038327827' },
  'Stowaway Kitchen': { address: '2528 Walnut St, Denver, CO 80205', phone: '+17205355525' },
  'Mint Indian Restaurant': { address: '1451 Wazee St, Denver, CO 80202', phone: '+13032956468' },
  'The Corner Beet': { address: '1401 Ogden St, Denver, CO 80218', phone: '+13038610300' },
  'Brooklyn’s Finest Pizza': { address: '825 16th St Mall, Denver, CO 80202', phone: '+13039535400' },
  'Jelly': { address: '600 E 13th Ave, Denver, CO 80203', phone: '+13038316301' },
  'Izzio Bakery & Café': { address: '2669 Larimer St, Denver, CO 80205', phone: '+17204293989' },
}

function mapOrdersFromRows(rows: Record<string, unknown>[]): {
  orders: Order[]
  rStages: Record<string, RestaurantOrderStage>
  cStages: Record<string, CourierTripStage>
} {
  const rStages: Record<string, RestaurantOrderStage> = {}
  const cStages: Record<string, CourierTripStage> = {}
  const orders: Order[] = rows.map(row => {
    const id = row.id as string
    if (row.restaurant_stage) rStages[id] = row.restaurant_stage as RestaurantOrderStage
    if (row.courier_stage) cStages[id] = row.courier_stage as CourierTripStage
    return {
      id,
      clientId: (row.client_id as string | null) ?? null,
      items: (row.items ?? []) as CartItem[],
      total: Number(row.total),
      address: row.address as Address,
      created: Number(row.created_at),
      shipdayOrderId: row.shipday_order_id != null ? Number(row.shipday_order_id) : null,
      shipdayStatus: (row.shipday_status as string | null) ?? null,
      trackingUrl: (row.tracking_url as string | null) ?? null,
      courierName: (row.courier_name as string | null) ?? null,
      courierPhone: (row.courier_phone as string | null) ?? null,
    }
  })
  return { orders, rStages, cStages }
}

function runMutation(query: PromiseLike<{ error: { message: string } | null }> | undefined, label: string) {
  if (!query) return
  void Promise.resolve(query).then(({ error }) => {
    if (error) console.error(`[Supabase ${label}]`, error.message)
  })
}

function syncCustomerSession(next: State, userId?: string | null) {
  if (!supabase) return
  runMutation(
    supabase.from('customer_sessions').upsert({
      client_id: getClientId(userId),
      address: next.address,
      saved_addresses: next.savedAddresses,
      favorites: next.favorites,
      hidden_restaurants: next.hiddenRestaurants,
      cart: next.cart,
      onboarded: next.onboarded,
      notifications: next.notifications,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'client_id' }),
    'customer_sessions.upsert',
  )
}

function loadState(): State {
  try { return { ...initialState, ...JSON.parse(localStorage.getItem(storageKey) ?? '{}') } }
  catch { return initialState }
}
export function totals(cart: CartItem[], tip = 0) {
  const subtotal = cart.reduce((sum, item) => sum + item.amount * item.quantity, 0)
  const fee = subtotal ? 399 : 0
  const tax = Math.round(subtotal * 0.09)
  return { subtotal, fee, tax, tip, total: subtotal + fee + tax + tip }
}
export function isDemoAddress(address: Address) {
  return address.street.trim().length >= 4 && /^802\d{2}$/.test(address.zip.trim())
}
function mergeItems(cart: CartItem[], items: CartItem[]) {
  const result = new Map(cart.map(item => [item.id, item]))
  for (const item of items) {
    const existing = result.get(item.id)
    result.set(item.id, { ...item, quantity: (existing?.quantity ?? 0) + item.quantity })
  }
  return [...result.values()]
}
function useStore() {
  const [state, setState] = useState(loadState)
  const [user, setUser] = useState<User | null>(null)
  const [remoteRestaurants, setRemoteRestaurants] = useState<Restaurant[] | null>(null)
  useEffect(() => { try { localStorage.setItem(storageKey, JSON.stringify(state)) } catch { /* Session state stays available. */ } }, [state])

  useEffect(() => {
    const client = supabase
    if (!client) return
    void client.auth.getSession().then(({ data }) => setUser(data.session?.user ?? null))
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null)
    })
    return () => subscription.unsubscribe()
  }, [])

  useEffect(() => {
    const client = supabase
    if (!client) return
    let cancelled = false

    async function hydrateFromSupabase() {
      if (!client) return
      try {
        const [ordersRes, courierRes, methodsRes, payoutsRes, restaurantsRes, itemsRes, sessionRes] = await Promise.all([
          client.from('orders').select('*').order('created_at', { ascending: false }),
          client.from('courier_profiles').select('*').eq('id', 'default-courier').maybeSingle(),
          client.from('payout_methods').select('*').order('created_at', { ascending: false }),
          client.from('payout_records').select('*').order('created_at', { ascending: false }),
          client.from('restaurants').select('*'),
          client.from('menu_items').select('restaurant_id, name, price, available'),
          client.from('customer_sessions').select('*').eq('client_id', getClientId(user?.id)).maybeSingle(),
        ])
        if (cancelled) return

        if (!restaurantsRes.error && restaurantsRes.data?.length) {
          const orderIndex = new Map(staticRestaurants.map((r, i) => [r.id, i]))
          const itemsByStore = new Map<string, { name: string; price: number }[]>()
          if (!itemsRes.error && itemsRes.data) {
            for (const row of itemsRes.data) {
              const rid = row.restaurant_id as string
              const list = itemsByStore.get(rid) ?? []
              list.push({ name: row.name as string, price: Number(row.price) })
              itemsByStore.set(rid, list)
            }
          }
          const merged: Restaurant[] = restaurantsRes.data
            .map(r => {
              const fallback = staticRestaurants.find(s => s.id === r.id)
              return {
                id: r.id as string,
                name: r.name as string,
                cuisine: r.cuisine as string,
                description: r.description as string,
                image: r.image as string,
                minutes: r.minutes as string,
                hours: r.hours as string,
                days: Array.isArray(r.days) ? r.days.map(Number) : (fallback?.days ?? [0, 1, 2, 3, 4, 5, 6]),
                opens: Number(r.opens),
                closes: Number(r.closes),
                items: itemsByStore.get(r.id as string) ?? fallback?.items ?? [],
              }
            })
            .sort((a, b) => (orderIndex.get(a.id) ?? 999) - (orderIndex.get(b.id) ?? 999))
          setRemoteRestaurants(merged)
        }

        setState(current => {
          const next = { ...current }

          if (!sessionRes.error && sessionRes.data) {
            if (sessionRes.data.address) next.address = sessionRes.data.address as Address
            if (Array.isArray(sessionRes.data.saved_addresses) && sessionRes.data.saved_addresses.length) {
              next.savedAddresses = sessionRes.data.saved_addresses as Address[]
            }
            if (Array.isArray(sessionRes.data.favorites) && sessionRes.data.favorites.length) {
              next.favorites = sessionRes.data.favorites as string[]
            }
            if (Array.isArray(sessionRes.data.hidden_restaurants) && sessionRes.data.hidden_restaurants.length) {
              next.hiddenRestaurants = sessionRes.data.hidden_restaurants as string[]
            }
            if (Array.isArray(sessionRes.data.cart) && sessionRes.data.cart.length && !current.cart.length) {
              next.cart = sessionRes.data.cart as CartItem[]
            }
            if (typeof sessionRes.data.onboarded === 'boolean') next.onboarded = current.onboarded || sessionRes.data.onboarded
            if (typeof sessionRes.data.notifications === 'boolean') next.notifications = sessionRes.data.notifications
          }

          if (!ordersRes.error && ordersRes.data) {
            const mapped = mapOrdersFromRows(ordersRes.data as Record<string, unknown>[])
            next.orders = mapped.orders
            next.restaurantOrderStages = { ...current.restaurantOrderStages, ...mapped.rStages }
            next.courierTripStages = { ...current.courierTripStages, ...mapped.cStages }
          }

          if (!courierRes.error && courierRes.data) {
            next.courierProfile = {
              name: courierRes.data.name,
              phone: courierRes.data.phone,
              vehicle: courierRes.data.vehicle,
              plate: courierRes.data.plate,
              verified: Boolean(courierRes.data.verified),
            }
            next.courierOnline = Boolean(courierRes.data.is_online)
          }

          if (!methodsRes.error && methodsRes.data?.length) {
            next.payoutMethods = methodsRes.data.map(m => ({
              id: m.id as string,
              kind: m.kind as 'bank' | 'upi',
              label: m.label as string,
              detail: m.detail as string,
            }))
            if (!next.payoutMethods.some(m => m.id === next.selectedPayoutId)) {
              next.selectedPayoutId = next.payoutMethods[0].id
            }
          }

          if (!payoutsRes.error && payoutsRes.data) {
            next.payoutHistory = payoutsRes.data.map(p => ({
              id: p.id as string,
              role: p.role as 'restaurant' | 'courier',
              amount: Number(p.amount),
              method: p.method as string,
              created: Number(p.created_at),
              status: p.status as 'Settled' | 'Processing',
            }))
          }

          const watercourseRow = !restaurantsRes.error ? restaurantsRes.data?.find(r => r.id === 'watercourse') : null
          if (watercourseRow) {
            next.restaurantOnline = Boolean(watercourseRow.is_online)
          }

          if (!itemsRes.error && itemsRes.data) {
            const unavailable: string[] = []
            const custom: Record<string, { name: string; price: number }[]> = {}
            const staticNames = new Map(staticRestaurants.map(r => [r.id, new Set(r.items.map(i => i.name))]))
            for (const row of itemsRes.data) {
              const rid = row.restaurant_id as string
              const name = row.name as string
              if (!row.available) unavailable.push(`${rid}::${name}`)
              if (!staticNames.get(rid)?.has(name)) {
                custom[rid] = [...(custom[rid] ?? []), { name, price: Number(row.price) }]
              }
            }
            next.unavailableDishes = unavailable
            next.customDishes = custom
          }

          return next
        })
      } catch {
        // Keep localStorage state if Supabase tables are not yet initialized.
      }
    }

    void hydrateFromSupabase()
    return () => { cancelled = true }
  }, [user?.id])

  const restaurants = useMemo(() => {
    const base = remoteRestaurants ?? staticRestaurants
    return base.map(r => {
      const seen = new Set(r.items.map(i => i.name))
      const extra = (state.customDishes[r.id] ?? []).filter(d => !seen.has(d.name))
      const combined = [...r.items, ...extra].filter(item => !state.unavailableDishes.includes(`${r.id}::${item.name}`))
      return { ...r, items: combined }
    })
  }, [remoteRestaurants, state.customDishes, state.unavailableDishes])

  const activeClientId = getClientId(user?.id)
  const customerOrders = useMemo(
    () => state.orders.filter(order => order.clientId === activeClientId),
    [state.orders, activeClientId],
  )

  async function refreshOrders() {
    if (!supabase) return
    const { data, error } = await supabase.from('orders').select('*').order('created_at', { ascending: false })
    if (error || !data) return
    const mapped = mapOrdersFromRows(data as Record<string, unknown>[])
    setState(current => ({
      ...current,
      orders: mapped.orders,
      restaurantOrderStages: { ...current.restaurantOrderStages, ...mapped.rStages },
      courierTripStages: { ...current.courierTripStages, ...mapped.cStages },
    }))
  }

  async function refreshOrderStatus(orderId: string) {
    if (!supabase) return null
    const orderNumber = `GC-${orderId.slice(0, 8).toUpperCase()}`
    const { data, error } = await supabase.functions.invoke('shipday-sync', {
      body: { action: 'get_order_status', orderId, orderNumber },
    })
    if (error || !data || data.error) return null
    setState(current => ({
      ...current,
      orders: current.orders.map(o => o.id === orderId ? {
        ...o,
        shipdayOrderId: data.shipdayOrderId ?? o.shipdayOrderId,
        shipdayStatus: data.shipdayStatus ?? o.shipdayStatus,
        trackingUrl: data.trackingUrl ?? o.trackingUrl,
        courierName: data.courierName ?? o.courierName,
        courierPhone: data.courierPhone ?? o.courierPhone,
      } : o),
      restaurantOrderStages: data.restaurantStage ? { ...current.restaurantOrderStages, [orderId]: data.restaurantStage } : current.restaurantOrderStages,
      courierTripStages: data.courierStage ? { ...current.courierTripStages, [orderId]: data.courierStage } : current.courierTripStages,
    }))
    return data
  }

  async function syncActiveShipdayOrders() {
    if (!supabase) return
    await supabase.functions.invoke('shipday-sync', { body: { action: 'sync_active' } })
    await refreshOrders()
  }

  return {
    ...state,
    customerOrders,
    user,
    refreshOrders,
    refreshOrderStatus,
    syncActiveShipdayOrders,
    signOut: async () => {
      await supabase?.auth.signOut()
      setUser(null)
    },
    restaurants,
    finishOnboarding: () => setState(current => {
      const next = { ...current, onboarded: true }
      syncCustomerSession(next, user?.id)
      return next
    }),
    saveAddress: (address: Address) => setState(current => {
      const key = (value: Address) => [value.street, value.unit, value.zip].join('|').toLowerCase()
      const next = { ...current, address, savedAddresses: [address, ...current.savedAddresses.filter(saved => key(saved) !== key(address))] }
      syncCustomerSession(next, user?.id)
      return next
    }),
    toggleFavorite: (id: string) => setState(current => {
      const next = {
        ...current, favorites: current.favorites.includes(id) ? current.favorites.filter(value => value !== id) : [...current.favorites, id],
      }
      syncCustomerSession(next, user?.id)
      return next
    }),
    setRestaurantHidden: (id: string, hidden: boolean) => setState(current => {
      const next = {
        ...current,
        hiddenRestaurants: hidden
          ? [...new Set([...current.hiddenRestaurants, id])]
          : current.hiddenRestaurants.filter(value => value !== id),
      }
      syncCustomerSession(next, user?.id)
      return next
    }),
    setNotifications: (notifications: boolean) => setState(current => {
      const next = { ...current, notifications }
      syncCustomerSession(next, user?.id)
      return next
    }),
    addItems: (items: CartItem[]) => setState(current => {
      const next = { ...current, cart: mergeItems(current.cart, items) }
      syncCustomerSession(next, user?.id)
      return next
    }),
    setQuantity: (id: string, quantity: number) => setState(current => {
      const next = {
        ...current, cart: current.cart.map(item => item.id === id ? { ...item, quantity } : item).filter(item => item.quantity > 0),
      }
      syncCustomerSession(next, user?.id)
      return next
    }),
    submitOrder: (id: string, tip: number, email = '', paymentMethod = '') => setState(current => {
      if (!current.address || !isDemoAddress(current.address) || !current.cart.length || current.orders.some(order => order.id === id)) return current
      const clientId = getClientId(user?.id)
      const order: Order = { id, clientId, items: current.cart, total: totals(current.cart, tip).total, address: current.address, created: Date.now() }
      const orderTotals = totals(current.cart, tip)
      const orderEmail = email || user?.email || ''
      const restName = current.cart[0]?.restaurant ?? 'Watercourse Foods'
      const restMeta = restaurantAddresses[restName] ?? { address: '837 E 17th Ave, Denver, CO 80218', phone: '+17204293989' }
      const customerAddress = [current.address.street, current.address.unit, `Denver, CO ${current.address.zip}`].filter(Boolean).join(', ')
      const orderNumber = `GC-${id.slice(0, 8).toUpperCase()}`

      runMutation(
        supabase?.from('orders').upsert({
          id: order.id,
          client_id: clientId,
          items: order.items,
          total: order.total,
          tip,
          address: order.address,
          email: orderEmail || null,
          payment_method: paymentMethod || null,
          restaurant_stage: 'new',
          courier_stage: 'offered',
          created_at: order.created,
        }, { onConflict: 'id' }),
        'orders.upsert',
      )

      if (supabase) {
        void supabase.functions.invoke('shipday-sync', {
          body: {
            action: 'create_order',
            orderId: id,
            orderNumber,
            order: {
              orderNumber,
              customerName: (user?.user_metadata?.full_name as string | undefined) || orderEmail.split('@')[0] || 'Ghost Couriers Customer',
              customerAddress,
              customerEmailAddress: orderEmail || 'customer@ghostcouriers.com',
              customerPhoneNumber: '+17204293989',
              restaurantName: restName,
              restaurantAddress: restMeta.address,
              restaurantPhoneNumber: restMeta.phone,
              orderItem: current.cart.map(item => ({
                name: item.name,
                detail: [item.option, item.notes].filter(Boolean).join(' · '),
                quantity: item.quantity,
                unitPrice: Number((item.amount / 100).toFixed(2)),
              })),
              deliveryFee: Number((orderTotals.fee / 100).toFixed(2)),
              tips: Number((tip / 100).toFixed(2)),
              tax: Number((orderTotals.tax / 100).toFixed(2)),
              totalOrderCost: Number((orderTotals.total / 100).toFixed(2)),
              paymentMethod: paymentMethod.toLowerCase().includes('cash') ? 'CASH' : 'CARD',
              deliveryInstruction: current.address.instructions || '',
            },
          },
        }).then(({ data, error }) => {
          if (error || !data || data.error) {
            if (error || data?.error) console.warn('[Shipday create_order]', error?.message ?? data?.error)
            return
          }
          setState(latest => ({
            ...latest,
            orders: latest.orders.map(o => o.id === id ? {
              ...o,
              shipdayOrderId: data.shipdayOrderId ?? null,
              shipdayStatus: data.shipdayStatus ?? 'NOT_ASSIGNED',
              trackingUrl: data.trackingUrl ?? null,
              courierName: data.courierName ?? null,
              courierPhone: data.courierPhone ?? null,
            } : o),
          }))
        })
      }

      const next = { ...current, orders: [order, ...current.orders], cart: [] }
      syncCustomerSession(next, user?.id)
      return next
    }),
    setRestaurantOnline: (restaurantOnline: boolean) => {
      runMutation(supabase?.from('restaurants').update({ is_online: restaurantOnline }).eq('id', 'watercourse'), 'restaurants.update')
      setState(current => ({ ...current, restaurantOnline }))
    },
    setRestaurantOrderStage: (orderId: string, stage: RestaurantOrderStage) => {
      runMutation(supabase?.from('orders').update({ restaurant_stage: stage }).eq('id', orderId), 'orders.restaurant_stage')
      setState(current => ({ ...current, restaurantOrderStages: { ...current.restaurantOrderStages, [orderId]: stage } }))
    },
    addPartnerRestaurant: (restaurant: Omit<PartnerRestaurant, 'id'>) => setState(current => ({
      ...current, partnerRestaurants: [{ ...restaurant, id: 'partner-' + Date.now() }, ...current.partnerRestaurants],
    })),
    addPartnerDish: (restaurantId: string, dish: { name: string; price: number; category?: string }) => {
      if (!restaurantId.startsWith('partner-')) {
        runMutation(supabase?.from('menu_items').upsert({ restaurant_id: restaurantId, name: dish.name, price: dish.price, category: dish.category ?? 'Mains', available: true }, { onConflict: 'restaurant_id,name' }), 'menu_items.upsert')
      }
      setState(current => {
        if (restaurantId.startsWith('partner-')) {
          return {
            ...current,
            partnerRestaurants: current.partnerRestaurants.map(r => r.id === restaurantId ? { ...r, items: [...r.items, { name: dish.name, price: dish.price }] } : r),
          }
        }
        const existing = current.customDishes[restaurantId] ?? []
        return { ...current, customDishes: { ...current.customDishes, [restaurantId]: [...existing, { name: dish.name, price: dish.price }] } }
      })
    },
    toggleDishAvailable: (restaurantId: string, dishName: string) => setState(current => {
      const key = `${restaurantId}::${dishName}`
      const exists = current.unavailableDishes.includes(key)
      runMutation(supabase?.from('menu_items').update({ available: exists }).match({ restaurant_id: restaurantId, name: dishName }), 'menu_items.update')
      return { ...current, unavailableDishes: exists ? current.unavailableDishes.filter(v => v !== key) : [...current.unavailableDishes, key] }
    }),
    setCourierOnline: (courierOnline: boolean) => {
      runMutation(supabase?.from('courier_profiles').update({ is_online: courierOnline }).eq('id', 'default-courier'), 'courier_profiles.online')
      setState(current => ({ ...current, courierOnline }))
    },
    setCourierTripStage: (orderId: string, stage: CourierTripStage) => {
      runMutation(supabase?.from('orders').update({ courier_stage: stage }).eq('id', orderId), 'orders.courier_stage')
      setState(current => ({ ...current, courierTripStages: { ...current.courierTripStages, [orderId]: stage } }))
    },
    updateCourierProfile: (profile: Partial<CourierProfile>) => {
      runMutation(supabase?.from('courier_profiles').update(profile).eq('id', 'default-courier'), 'courier_profiles.update')
      setState(current => ({ ...current, courierProfile: { ...current.courierProfile, ...profile } }))
    },
    addPayoutMethod: (method: Omit<PayoutMethod, 'id'>) => {
      const id = 'payout-' + Date.now()
      runMutation(supabase?.from('payout_methods').insert({ id, ...method }), 'payout_methods.insert')
      setState(current => ({ ...current, payoutMethods: [{ ...method, id }, ...current.payoutMethods], selectedPayoutId: id }))
    },
    selectPayoutMethod: (selectedPayoutId: string) => setState(current => ({ ...current, selectedPayoutId })),
    requestPayout: (role: 'restaurant' | 'courier', amount: number) => setState(current => {
      if (amount <= 0) return current
      const method = current.payoutMethods.find(m => m.id === current.selectedPayoutId)?.label ?? 'Bank account'
      const record: PayoutRecord = { id: 'pay-' + Date.now(), role, amount, method, created: Date.now(), status: 'Settled' }
      runMutation(supabase?.from('payout_records').insert({ id: record.id, role: record.role, amount: record.amount, method: record.method, status: record.status, created_at: record.created }), 'payout_records.insert')
      return { ...current, payoutHistory: [record, ...current.payoutHistory] }
    }),
  }
}
const StoreContext = createContext<ReturnType<typeof useStore> | null>(null)
export function StoreProvider({ children }: { children: ReactNode }) {
  return <StoreContext.Provider value={useStore()}>{children}</StoreContext.Provider>
}
export function useDelivery() {
  const store = useContext(StoreContext)
  if (!store) throw new Error('Delivery state requires StoreProvider')
  return store
}