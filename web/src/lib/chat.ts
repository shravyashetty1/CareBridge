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

// Thursday: replaced by supabase.functions.invoke('chat', { body: { messages } })
export async function sendChat(messages: ChatMessage[]): Promise<ChatReply> {
  void messages
  await new Promise((resolve) => setTimeout(resolve, 1000))

  return {
    reply: 'Here are two nearby needs from verified care homes.',
    needs: [
      {
        post_id: 'sample-post-1',
        home_name: 'Asha Care Home',
        home_type: 'orphanage',
        item: 'Rice and lentils',
        quantity: 10,
        unit: 'kg',
        urgency: 'urgent',
        distance_km: 2.4,
      },
      {
        post_id: 'sample-post-2',
        home_name: 'Shanti Senior Home',
        home_type: 'old_age_home',
        item: 'Hygiene wipes',
        quantity: 6,
        unit: 'packets',
        urgency: 'medium',
        distance_km: 4.1,
      },
    ],
    suggestions: ['Show urgent needs only', 'How do drop-offs work?'],
  }
}
