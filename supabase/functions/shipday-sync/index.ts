// Supabase Edge Function: shipday-sync
// Deploy with: npx supabase functions deploy shipday-sync
// Set secret with: npx supabase secrets set SHIPDAY_API_KEY=5wODkOBeoO.09BaJN5BzbQ1WOIiMUki

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function mapShipdayStages(shipdayStatus: string | null | undefined) {
  switch (shipdayStatus) {
    case 'ALREADY_DELIVERED':
      return { restaurant_stage: 'completed', courier_stage: 'delivered' }
    case 'PICKED_UP':
    case 'READY_TO_DELIVER':
      return { restaurant_stage: 'completed', courier_stage: 'picked_up' }
    case 'STARTED':
      return { restaurant_stage: 'ready', courier_stage: 'to_pickup' }
    case 'NOT_STARTED_YET':
      return { restaurant_stage: 'preparing', courier_stage: 'to_pickup' }
    case 'FAILED_DELIVERY':
      return { restaurant_stage: 'completed', courier_stage: 'delivered' }
    default:
      return { restaurant_stage: 'new', courier_stage: 'offered' }
  }
}

async function fetchShipdayOrder(orderNumber: string, shipdayKey: string) {
  const res = await fetch(`https://api.shipday.com/orders/${encodeURIComponent(orderNumber)}`, {
    headers: { Authorization: `Basic ${shipdayKey}` },
  })
  if (!res.ok) return null
  const list = await res.json()
  return Array.isArray(list) && list.length > 0 ? list[0] : null
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  const shipdayKey = Deno.env.get('SHIPDAY_API_KEY')
  if (!shipdayKey) return json({ error: 'SHIPDAY_API_KEY is not configured.' }, 500)

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const db = supabaseUrl && serviceRoleKey ? createClient(supabaseUrl, serviceRoleKey) : null

  try {
    const payload = await req.json()
    const action = payload?.action as 'create_order' | 'get_order_status' | 'sync_active'

    if (action === 'create_order') {
      const { orderId, orderNumber, order } = payload
      if (!orderId || !orderNumber || !order) return json({ error: 'Missing order payload' }, 400)

      const shipdayRes = await fetch('https://api.shipday.com/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${shipdayKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(order),
      })
      const created = await shipdayRes.json()
      if (!shipdayRes.ok || created?.success === false) {
        return json({ error: created?.response ?? created?.message ?? 'Shipday order creation failed' }, shipdayRes.status || 400)
      }

      const details = await fetchShipdayOrder(orderNumber, shipdayKey)
      const shipdayOrderId = details?.orderId ?? created?.orderId ?? null
      const shipdayStatus = details?.orderStatus?.orderState ?? 'NOT_ASSIGNED'
      const trackingUrl = details?.trackingLink ?? null
      const courierName = details?.assignedCarrier?.name ?? null
      const courierPhone = details?.assignedCarrier?.phoneNumber ?? null
      const stages = mapShipdayStages(shipdayStatus)

      if (db) {
        await db.from('orders').update({
          shipday_order_id: shipdayOrderId,
          shipday_status: shipdayStatus,
          tracking_url: trackingUrl,
          courier_name: courierName,
          courier_phone: courierPhone,
          ...stages,
        }).eq('id', orderId)
      }

      return json({
        shipdayOrderId,
        shipdayStatus,
        trackingUrl,
        courierName,
        courierPhone,
        restaurantStage: stages.restaurant_stage,
        courierStage: stages.courier_stage,
      })
    }

    if (action === 'get_order_status') {
      const { orderId, orderNumber } = payload
      if (!orderNumber) return json({ error: 'Missing orderNumber' }, 400)

      const details = await fetchShipdayOrder(orderNumber, shipdayKey)
      if (!details) return json({ error: 'Order not found in Shipday' }, 404)

      const shipdayOrderId = details.orderId ?? null
      const shipdayStatus = details.orderStatus?.orderState ?? 'NOT_ASSIGNED'
      const trackingUrl = details.trackingLink ?? null
      const courierName = details.assignedCarrier?.name ?? null
      const courierPhone = details.assignedCarrier?.phoneNumber ?? null
      const stages = mapShipdayStages(shipdayStatus)

      if (db && orderId) {
        await db.from('orders').update({
          shipday_order_id: shipdayOrderId,
          shipday_status: shipdayStatus,
          tracking_url: trackingUrl,
          courier_name: courierName,
          courier_phone: courierPhone,
          ...stages,
        }).eq('id', orderId)
      }

      return json({
        shipdayOrderId,
        shipdayStatus,
        trackingUrl,
        courierName,
        courierPhone,
        restaurantStage: stages.restaurant_stage,
        courierStage: stages.courier_stage,
      })
    }

    if (action === 'sync_active') {
      if (!db) return json({ error: 'Database client unavailable' }, 500)
      const { data: rows } = await db
        .from('orders')
        .select('id, shipday_order_id, shipday_status')
        .not('shipday_order_id', 'is', null)
        .neq('shipday_status', 'ALREADY_DELIVERED')
        .order('created_at', { ascending: false })
        .limit(20)

      let updated = 0
      for (const row of rows ?? []) {
        const orderNumber = `GC-${String(row.id).slice(0, 8).toUpperCase()}`
        const details = await fetchShipdayOrder(orderNumber, shipdayKey)
        if (!details) continue
        const shipdayStatus = details.orderStatus?.orderState ?? row.shipday_status
        const stages = mapShipdayStages(shipdayStatus)
        await db.from('orders').update({
          shipday_status: shipdayStatus,
          tracking_url: details.trackingLink ?? null,
          courier_name: details.assignedCarrier?.name ?? null,
          courier_phone: details.assignedCarrier?.phoneNumber ?? null,
          ...stages,
        }).eq('id', row.id)
        updated++
      }

      return json({ ok: true, updated })
    }

    return json({ error: 'Unknown action' }, 400)
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'Unexpected error' }, 500)
  }
})
