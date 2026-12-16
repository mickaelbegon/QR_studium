import { createRoot } from 'react-dom/client'
import App from './App'
import { StudentWindow, isStudentWindow } from './StudentWindow'
import 'katex/dist/katex.min.css'
import './styles.css'

createRoot(document.getElementById('root')!).render(isStudentWindow() ? <StudentWindow /> : <App />)
