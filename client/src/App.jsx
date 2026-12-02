import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { lazy, Suspense, useEffect } from 'react';

import useAuthStore from './store/authStore';
import ProtectedRoute from './router/ProtectedRoute';

// Layout
import AppLayout from './components/layout/AppLayout';

// Auth pages
const LoginPage = lazy(() => import('./features/auth/LoginPage'));
const SignupPage = lazy(() => import('./features/auth/SignupPage'));
const ResetPasswordPage = lazy(() => import('./features/auth/ResetPasswordPage'));

// Features
const DashboardPage = lazy(() => import('./features/dashboard/DashboardPage'));
const ProductsListPage = lazy(() => import('./features/products/ProductsListPage'));
const ProductFormPage = lazy(() => import('./features/products/ProductFormPage'));
const ProductDetailPage = lazy(() => import('./features/products/ProductDetailPage'));

const ReceiptsList = lazy(() => import('./features/receipts/ReceiptsList'));
const ReceiptForm = lazy(() => import('./features/receipts/ReceiptForm'));
const ReceiptDetail = lazy(() => import('./features/receipts/ReceiptDetail'));

const DeliveriesList = lazy(() => import('./features/deliveries/DeliveriesList'));
const DeliveryForm = lazy(() => import('./features/deliveries/DeliveryForm'));
const DeliveryDetail = lazy(() => import('./features/deliveries/DeliveryDetail'));

const AdjustmentsList = lazy(() => import('./features/adjustments/AdjustmentsList'));
const AdjustmentForm = lazy(() => import('./features/adjustments/AdjustmentForm'));
const AdjustmentDetail = lazy(() => import('./features/adjustments/AdjustmentDetail'));

const LedgerPage = lazy(() => import('./features/ledger/LedgerPage'));

const SettingsPage = lazy(() => import('./features/settings/SettingsPage'));
const ProfilePage = lazy(() => import('./features/profile/ProfilePage'));

const StaffPage = lazy(() => import('./features/settings/StaffPage'));
const NotificationsPage = lazy(() => import('./features/settings/NotificationsPage'));

export default function App() {
  const initialize = useAuthStore((s) => s.initialize);

  // Initialize Supabase session once on mount
  useEffect(() => initialize(), [initialize]);

  return (
    <BrowserRouter>
      {/* Toast notifications */}
      <Toaster
        position="top-right"
        toastOptions={{
          style: {
            background: '#202020',
            color: '#F8FAFC',
            border: '1px solid rgba(255,255,255,0.1)',
            borderRadius: '12px',
            fontSize: '14px',
          },
          success: { iconTheme: { primary: '#10B981', secondary: '#202020' } },
          error:   { iconTheme: { primary: '#EF4444', secondary: '#202020' } },
        }}
      />

      <Suspense fallback={<div role="status" className="p-6">Loading page…</div>}>
      <Routes>
        {/* Public routes */}
        <Route path="/login"          element={<LoginPage />} />
        <Route path="/signup"         element={<SignupPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />

        {/* Protected routes — all roles */}
        <Route element={<ProtectedRoute allowedRoles={['manager', 'staff']} />}>
          <Route element={<AppLayout />}>
            <Route path="/dashboard"   element={<DashboardPage />} />
            <Route path="/products"    element={<ProductsListPage />} />
            <Route path="/products/:id" element={<ProductDetailPage />} />
            {/* Phase 2+ routes will be added here */}
            <Route path="/receipts"    element={<ReceiptsList />} />
            <Route path="/receipts/new" element={<ReceiptForm />} />
            <Route path="/receipts/:id" element={<ReceiptDetail />} />
            
            <Route path="/deliveries"  element={<DeliveriesList />} />
            <Route path="/deliveries/new" element={<DeliveryForm />} />
            <Route path="/deliveries/:id" element={<DeliveryDetail />} />
            
            <Route path="/adjustments" element={<AdjustmentsList />} />
            <Route path="/adjustments/new" element={<AdjustmentForm />} />
            <Route path="/adjustments/:id" element={<AdjustmentDetail />} />
            
            <Route path="/profile"     element={<ProfilePage />} />
          </Route>
        </Route>

        {/* Manager-only routes */}
        <Route element={<ProtectedRoute allowedRoles={['manager']} />}>
          <Route element={<AppLayout />}>
            <Route path="/products/new" element={<ProductFormPage />} />
            <Route path="/products/:id/edit" element={<ProductFormPage />} />
            <Route path="/ledger" element={<LedgerPage />} />
            <Route path="/staff" element={<StaffPage />} />
            <Route path="/notifications" element={<NotificationsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
          </Route>
        </Route>

        {/* Default redirect */}
        <Route path="/"  element={<Navigate to="/dashboard" replace />} />
        <Route path="*"  element={<Navigate to="/dashboard" replace />} />
      </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
