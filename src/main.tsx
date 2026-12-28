import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import {ThemeProvider} from './contexts/ThemeContext'

createRoot(document.getElementById("root")!).render(
  <ThemeProvider><App/></ThemeProvider>
);

if(import.meta.env.PROD && "serviceWorker" in navigator){
  void navigator.serviceWorker.register("/sw.js").catch(()=>console.warn("Offline loading unavailable."));
}
