import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom'
import Browse from './pages/Browse'
import Login from './pages/Login'
import Matches from './pages/Matches'
import MyPosts from './pages/MyPosts'
import PledgeNew from './pages/PledgeNew'
import PledgeStatus from './pages/PledgeStatus'
import MyPledges from './pages/MyPledges'
import Post from './pages/Post'
import Register from './pages/Register'
import Welcome from './pages/Welcome'
import Waiting from './pages/Waiting'
import NavBar from './components/NavBar'
import ChatWidget from './components/ChatWidget'
import { NO_SIDEBAR_ROUTES, useNavItems } from './hooks/useNavItems'
import AdminQueue from './pages/AdminQueue'

function Shell() {
  const navItems = useNavItems()
  const { pathname } = useLocation()
  const hasSidebar = navItems !== null && !NO_SIDEBAR_ROUTES.has(pathname)

  return (
    <>
      {/* Phone keeps room for the bottom bar. Tablet/laptop make room for the sidebar. */}
      <div className={'pb-24 md:pb-0 ' + (hasSidebar ? 'md:pl-20 xl:pl-64' : '')}>
        <Routes>
          <Route path="/waiting" element={<Waiting />} />
          <Route path="/" element={<Welcome />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/post" element={<Post />} />
          <Route path="/my-posts" element={<MyPosts />} />
          <Route path="/browse" element={<Browse />} />
          <Route path="/pledge/new" element={<PledgeNew />} />
          <Route path="/pledge/:id" element={<PledgeStatus />} />
          <Route path="/my-pledges" element={<MyPledges />} />
          <Route path="/matches" element={<Matches />} />
          <Route path="/admin" element={<AdminQueue />} />
        </Routes>
      </div>
      {navItems && <NavBar items={navItems} />}
      <ChatWidget />
    </>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <Shell />
    </BrowserRouter>
  )
}
