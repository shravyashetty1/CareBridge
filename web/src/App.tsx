import { BrowserRouter, Route, Routes } from 'react-router-dom'
import Browse from './pages/Browse'
import Login from './pages/Login'
import Matches from './pages/Matches'
import MyPosts from './pages/MyPosts'
import Pledge from './pages/Pledge'
import Post from './pages/Post'
import Register from './pages/Register'
import Welcome from './pages/Welcome'
import Waiting from './pages/Waiting'
import NavBar from './components/NavBar'
import AdminQueue from './pages/AdminQueue'

export default function App() {
  return (
    <BrowserRouter>
      <div className="pb-24">
      <Routes>
        <Route path="/waiting" element={<Waiting />} />
        <Route path="/" element={<Welcome />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/post" element={<Post />} />
        <Route path="/my-posts" element={<MyPosts />} />
        <Route path="/browse" element={<Browse />} />
        <Route path="/pledge/:id" element={<Pledge />} />
        <Route path="/matches" element={<Matches />} />
        <Route path="/admin" element={<AdminQueue />} />
      </Routes>
      </div>
      <NavBar />
    </BrowserRouter>
  )
}