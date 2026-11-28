import { useSession } from '../hooks/useSession'

export default function Welcome() {
  const { user, loading } = useSession()
  return (
    <div className="p-6">
      <h1 className="text-2xl font-semibold text-teal-700">Welcome</h1>
      <p className="mt-2 text-stone-600">
        {loading ? 'Checking session...' : user ? `Signed in as ${user.email}` : 'Not signed in'}
      </p>
    </div>
  )
}