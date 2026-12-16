import React, { useEffect } from 'react'
import { Routes, Route } from 'react-router-dom'
import { useDispatch } from 'react-redux'
import axios from 'axios'
import Home from './pages/home.jsx'
import Auth from './pages/Auth.jsx'
import { setUserData } from './redux/userSlice.js'

export const serverUrl = import.meta.env.VITE_SERVER_URL || "http://localhost:8000"


function App() {

  const dispatch = useDispatch();
  useEffect(() => {
    const getUser = async () => {
      try {
        const result = await axios.get(`${serverUrl}/api/user/currentUser`, { withCredentials: true })
       dispatch(setUserData(result.data.user));
      } catch (error) {
        console.error("Error fetching current user:", error)
        dispatch(setUserData(null));
      }
    }
    getUser()
  }, [dispatch])

  return (
    <Routes>

      <Route path='/' element={<Home />} />
      <Route path='/auth' element={<Auth/>} />

    </Routes>
  )
}

export default App