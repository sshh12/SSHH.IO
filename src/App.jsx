import CoffeeChat from './components/CoffeeChat';
import Index from './components/Index';

export default function App() {
  return window.location.pathname.startsWith('/coffee-chat') ? <CoffeeChat /> : <Index />;
}
