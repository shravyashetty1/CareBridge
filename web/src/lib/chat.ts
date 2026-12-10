import { supabase } from './supabase'

export interface NeedCard {
  post_id: string
  home_name: string
  home_type: 'orphanage' | 'old_age_home'
  item: string
  quantity: number
  unit: string
  urgency: 'low' | 'medium' | 'urgent'
  distance_km: number
}

export interface ChatReply {
  reply: string
  needs?: NeedCard[]
  suggestions?: string[]
}

export interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
}

// The donor's location, asked once per visit (5 s timeout). If it's refused or
// unavailable, the server searches around central Bengaluru, like Browse does.
let cachedPoint: Promise<{ lat: number; lng: number } | null> | null = null
function donorPoint(): Promise<{ lat: number; lng: number } | null> {
  if (!cachedPoint) {
    cachedPoint = new Promise((resolve) => {
      if (!('geolocation' in navigator)) return resolve(null)
      navigator.geolocation.getCurrentPosition(
        (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
        () => resolve(null),
        { timeout: 5000, maximumAge: 10 * 60 * 1000 },
      )
    })
  }
  return cachedPoint
}

// Calls the "chat" Edge Function (supabase/functions/chat). It returns ChatReply.
export async function sendChat(messages: ChatMessage[]): Promise<ChatReply> {
  const location = await donorPoint()
  const { data, error } = await supabase.functions.invoke('chat', { body: { messages, location } })
  if (error) throw error
  const reply = data as ChatReply | null
  if (!reply || typeof reply.reply !== 'string') throw new Error('Unexpected reply from the assistant')
  return reply
}
