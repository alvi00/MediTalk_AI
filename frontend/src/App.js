import { BrowserRouter, Routes, Route } from "react-router-dom";
import LandingPage from "./pages/LandingPage";
import ChatPage from "./pages/ChatPage";
import SummaryPage from "./pages/SummaryPage";
import "./App.css";

function App() {
  return (
    <div className="App">
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/chat/:conversationId" element={<ChatPage />} />
          <Route path="/summary/:conversationId" element={<SummaryPage />} />
        </Routes>
      </BrowserRouter>
    </div>
  );
}

export default App;