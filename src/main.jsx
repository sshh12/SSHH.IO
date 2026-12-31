import { createRoot } from 'react-dom/client';
import App from './App';
import { registerWebMcpTools } from './webmcp';

const root = createRoot(document.getElementById('root'));
root.render(<App />);
registerWebMcpTools();
