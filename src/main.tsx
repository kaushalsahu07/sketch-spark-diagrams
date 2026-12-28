import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import './index.css'
import {cloudEnabled} from './cloud/api'
import {CloudLogin} from './cloud/CloudLogin'
import {ThemeProvider} from './contexts/ThemeContext'

createRoot(document.getElementById("root")!).render(
  <ThemeProvider>{cloudEnabled?<CloudLogin><App/></CloudLogin>:<App/>}</ThemeProvider>
);

if(import.meta.env.PROD && "serviceWorker" in navigator){
  void navigator.serviceWorker.register("/sw.js").catch(()=>console.warn("Offline loading unavailable."));
}
