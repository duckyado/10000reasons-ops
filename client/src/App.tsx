import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import { Route, Switch } from "wouter";
import ResetPassword from "./pages/ResetPassword";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import Dashboard from "./pages/Dashboard";
import Inventory from "./pages/Inventory";
import Portioning from "./pages/Portioning";
import StockRequests from "./pages/StockRequests";
import Users from "./pages/Users";
import Home from "./pages/Home";
import CountHistory from "./pages/CountHistory";
import ActivityLog from "./pages/ActivityLog";
import ReconcileHistory from "./pages/ReconcileHistory";
import OwnerNotifications from "./pages/OwnerNotifications";
import Roster from "./pages/Roster";
import LabStudentPromo from "./pages/LabStudentPromo";

function Router() {
  return (
    <Switch>
      <Route path="/" component={Home} />
      <Route path="/reset-password" component={ResetPassword} />
      <Route path="/dashboard" component={Dashboard} />
      <Route path="/inventory" component={Inventory} />
      <Route path="/count-history" component={CountHistory} />
      <Route path="/activity-log" component={ActivityLog} />
      <Route path="/reconcile-history" component={ReconcileHistory} />
      <Route path="/owner-alerts" component={OwnerNotifications} />
      <Route path="/portioning" component={Portioning} />
      <Route path="/stock-requests" component={StockRequests} />
      <Route path="/roster" component={Roster} />
      <Route path="/lab-student-promo" component={LabStudentPromo} />
      <Route path="/users" component={Users} />
      <Route path="/404" component={NotFound} />
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="light">
        <TooltipProvider>
          <Toaster />
          <Router />
        </TooltipProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
