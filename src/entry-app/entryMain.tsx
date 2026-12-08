import { createRoot } from 'react-dom/client';
import { EntryStandaloneApp } from './EntryStandaloneApp';
import './entry.css';

createRoot(document.getElementById('entry-root')!).render(<EntryStandaloneApp />);
