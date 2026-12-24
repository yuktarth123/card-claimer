import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import Index from "./pages/Index.tsx";
import NotFound from "./pages/NotFound.tsx";
import Admin from "./pages/Admin.tsx";
import Leaderboard from "./pages/Leaderboard.tsx";
import Slabs from "./pages/Slabs.tsx";
import Singles from "./pages/Singles.tsx";
import Sealed from "./pages/Sealed.tsx";
import Accessories from "./pages/Accessories.tsx";
import BoxBreaks from "./pages/BoxBreaks.tsx";
import LiveBreak from "./pages/LiveBreak.tsx";
import LiveBreakChat from "./pages/LiveBreakChat.tsx";
import Bidding from "./pages/Bidding.tsx";
import ProductDetail from "./pages/ProductDetail.tsx";
import { AnalyticsTracker } from "./components/AnalyticsTracker.tsx";
import { BottomNav, TopNav } from "./components/BottomNav.tsx";

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <AnalyticsTracker />
        <TopNav />
        <Routes>
          <Route path="/" element={<Index />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="/leaderboard" element={<Leaderboard />} />
          <Route path="/slabs" element={<Slabs />} />
          <Route path="/singles" element={<Singles />} />
          <Route path="/sealed" element={<Sealed />} />
          <Route path="/accessories" element={<Accessories />} />
          <Route path="/item/:id" element={<ProductDetail />} />
          <Route path="/breaks" element={<BoxBreaks />} />
          <Route path="/breaks/:breakId" element={<LiveBreak />} />
          <Route path="/breaks/:breakId/chat" element={<LiveBreakChat />} />
          <Route path="/bidding" element={<Bidding />} />
          {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
          <Route path="*" element={<NotFound />} />
        </Routes>
        <BottomNav />
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
