import { unitLabel } from '../../lib/inventoryFormat';
import React, { useState, useEffect } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { ChevronLeft, Save, CheckCircle2, XCircle, Loader2 } from 'lucide-react';
import { motion } from 'framer-motion';
import api from '../../lib/api';
import toast from 'react-hot-toast';

const UOM_OPTIONS = ['pcs', 'kg', 'L', 'm', 'box', 'pack', 'pallet', 'dozen'];

export default function ProductFormPage() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const navigate = useNavigate();

  const [loading, setLoading] = useState(isEdit);
  const [loadError, setLoadError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);

  // Real-time SKU validation state
  const [skuChecking, setSkuChecking] = useState(false);
  const [skuAvailable, setSkuAvailable] = useState(null);

  const [formData, setFormData] = useState({
    name: '',
    sku: '',
    category: '',
    unit_of_measure: 'pcs',
    reorder_threshold: 0,
    // Only used for create
    initial_stock: 0,
    warehouse_id: '',
  });

  const [warehouses, setWarehouses] = useState([]);

  useEffect(() => {
    const request = new AbortController();
    // Fetch warehouses for dropdown
    api.get('/warehouses', { signal: request.signal })
      .then(res => setWarehouses(res.data.data || []))
      .catch(err => console.error('Failed to load warehouses', err));

    if (isEdit) {
      api.get(`/products/${id}`, { signal: request.signal })
        .then(res => {
          const product = res.data.data;
          setFormData({
            name: product.name || '',
            sku: product.sku || '',
            category: product.category || '',
            unit_of_measure: unitLabel(product.unit_of_measure || 'pcs'),
            reorder_threshold: product.reorder_threshold || 0,
          });
          setSkuAvailable(true);
        })
        .catch(err => { if (!request.signal.aborted) setLoadError(err.message); })
        .finally(() => { if (!request.signal.aborted) setLoading(false); });
    }
    return () => request.abort();
  }, [id, isEdit, attempt]);

  // Debounced SKU uniqueness check
  useEffect(() => {
    if (!formData.sku) return;

    const request = new AbortController();
    const timeoutId = setTimeout(async () => {
      setSkuChecking(true);
      try {
        const res = await api.get(`/products/search?q=${encodeURIComponent(formData.sku)}`, { signal: request.signal });
        const matches = res.data.data || [];
        const exactMatch = matches.find(p => p.sku === formData.sku);

        if (exactMatch && exactMatch.id !== id) {
          setSkuAvailable(false);
        } else {
          setSkuAvailable(true);
        }
      } catch {
        if (!request.signal.aborted) setSkuAvailable(null);
      } finally {
        if (!request.signal.aborted) setSkuChecking(false);
      }
    }, 500);

    return () => { clearTimeout(timeoutId); request.abort(); };
  }, [formData.sku, id]);

  const handleChange = (e) => {
    const { name, value, type } = e.target;
    if (name === 'sku') { setSkuAvailable(null); setSkuChecking(false); }
    setFormData(prev => ({
      ...prev,
      [name]: type === 'number' ? Number(value) : value
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (skuAvailable === false) {
      toast.error('Please fix SKU errors before saving.');
      return;
    }

    setSaving(true);
    try {
      if (isEdit) {
        await api.put(`/products/${id}`, formData);
        toast.success('Product updated successfully.');
        navigate(`/products/${id}`);
      } else {
        const res = await api.post('/products', formData);
        toast.success('Product created successfully.');
        navigate(`/products/${res.data.data.id || ''}`);
      }
    } catch (err) {
      toast.error(err.message || 'Failed to save product');
    } finally {
      setSaving(false);
    }
  };

  if (loadError) return <div role="alert" className="p-6">{loadError} <button onClick={() => { setLoading(true); setLoadError(null); setAttempt(n => n + 1); }}>Retry</button></div>;
  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center h-full">
        <Loader2 className="w-8 h-8 text-brand-primary animate-spin" />
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="px-8 py-4 border-b border-white/5 bg-background-dark/50 backdrop-blur-xl flex items-center gap-4 sticky top-0 z-10">
        <Link aria-label="Back to products" to="/products" className="p-2 text-text-secondary hover:text-white hover:bg-white/5 rounded-lg transition-colors">
          <ChevronLeft className="w-5 h-5" />
        </Link>
        <div>
          <h1 className="text-xl font-heading font-bold text-white tracking-tight">
            {isEdit ? 'Edit Product' : 'Create Product'}
          </h1>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-8">
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          className="max-w-2xl mx-auto glass-card rounded-2xl p-8 shadow-2xl"
        >
          <form onSubmit={handleSubmit} className="space-y-6">

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-2">
                <label htmlFor="product-name" className="text-xs font-medium text-text-muted uppercase tracking-wider ml-1">
                  Product Name <span className="text-rose-500">*</span>
                </label>
                <input
                  required
                  type="text"
                  id="product-name" name="name"
                  value={formData.name}
                  onChange={handleChange}
                  placeholder="e.g. Widget A"
                  className="w-full glass-input px-4 py-3 outline-none"
                />
              </div>

              <div className="space-y-2">
                <label htmlFor="product-sku" className="text-xs font-medium text-text-muted uppercase tracking-wider ml-1">
                  SKU <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <input
                    required
                    type="text"
                    id="product-sku" name="sku"
                    value={formData.sku}
                    onChange={handleChange}
                    placeholder="e.g. WGT-001"
                    className={`w-full glass-input px-4 py-3 outline-none ${
                      skuAvailable === false ? 'border-rose-500/50 focus:border-rose-500 focus:ring-rose-500/20' : 
                      skuAvailable === true ? 'border-emerald-500/30 focus:border-emerald-500 focus:ring-emerald-500/20' : ''
                    }`}
                  />
                  <div className="absolute right-3 top-1/2 -translate-y-1/2">
                    {skuChecking && <Loader2 className="w-4 h-4 text-text-muted animate-spin" />}
                    {!skuChecking && skuAvailable === true && <CheckCircle2 className="w-4 h-4 text-emerald-500 drop-shadow-sm" />}
                    {!skuChecking && skuAvailable === false && <XCircle className="w-4 h-4 text-rose-500 drop-shadow-sm" />}
                  </div>
                </div>
                {!skuChecking && skuAvailable === false && (
                  <p className="text-xs font-medium text-rose-400 mt-1 ml-1">✕ SKU already in use</p>
                )}
                {!skuChecking && skuAvailable === true && formData.sku && (
                  <p className="text-xs font-medium text-emerald-400 mt-1 ml-1">✓ Available</p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-2">
                <label htmlFor="product-category" className="text-xs font-medium text-text-muted uppercase tracking-wider ml-1">
                  Category <span className="text-rose-500">*</span>
                </label>
                <input
                  required
                  type="text"
                  id="product-category" name="category"
                  value={formData.category}
                  onChange={handleChange}
                  placeholder="e.g. Electronics"
                  className="w-full glass-input px-4 py-3 outline-none"
                />
              </div>

              <div className="space-y-2">
                <label htmlFor="product-unit_of_measure" className="text-xs font-medium text-text-muted uppercase tracking-wider ml-1">
                  Unit of Measure <span className="text-rose-500">*</span>
                </label>
                <select
                  required
                  id="product-unit_of_measure" name="unit_of_measure"
                  value={formData.unit_of_measure}
                  onChange={handleChange}
                  className="w-full glass-input px-4 py-3 outline-none appearance-none cursor-pointer text-white"
                >
                  {[...new Set([...UOM_OPTIONS, formData.unit_of_measure])].map(uom => (
                    <option key={uom} value={uom} className="bg-background-dark text-white">
                      {unitLabel(uom)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-2">
                <label htmlFor="product-reorder_threshold" className="text-xs font-medium text-text-muted uppercase tracking-wider ml-1">
                  Reorder Threshold
                </label>
                <input
                  type="number"
                  min="0"
                  id="product-reorder_threshold" name="reorder_threshold"
                  value={formData.reorder_threshold}
                  onChange={handleChange}
                  className="w-full glass-input px-4 py-3 outline-none"
                />
                <p className="text-xs text-text-muted ml-1">Alert triggers below this quantity</p>
              </div>

              {!isEdit && (
                <>
                  <div className="space-y-2">
                    <label htmlFor="product-initial_stock" className="text-xs font-medium text-text-muted uppercase tracking-wider ml-1">
                      Initial Stock
                    </label>
                    <input
                      type="number"
                      min="0"
                      id="product-initial_stock" name="initial_stock"
                      value={formData.initial_stock}
                      onChange={handleChange}
                      className="w-full glass-input px-4 py-3 outline-none"
                    />
                  </div>

                  <div className="space-y-2 md:col-span-2">
                    <label htmlFor="product-warehouse_id" className="text-xs font-medium text-text-muted uppercase tracking-wider ml-1">
                      Warehouse (for initial stock)
                    </label>
                    <select
                      id="product-warehouse_id" name="warehouse_id"
                      value={formData.warehouse_id}
                      onChange={handleChange}
                      required={formData.initial_stock > 0}
                      className="w-full glass-input px-4 py-3 outline-none appearance-none cursor-pointer text-white"
                    >
                      <option value="" className="bg-background-dark text-text-muted">Select a warehouse...</option>
                      {warehouses.map(wh => (
                        <option key={wh.id} value={wh.id} className="bg-background-dark text-white">{wh.name}</option>
                      ))}
                    </select>
                  </div>
                </>
              )}
            </div>

            <div className="pt-8 mt-6 border-t border-white/5 flex items-center justify-end gap-4">
              <button
                type="button"
                onClick={() => navigate('/products')}
                className="px-6 py-2.5 rounded-xl font-medium text-text-secondary border border-white/10 hover:bg-white/5 hover:text-white transition-colors"
                disabled={saving}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || skuAvailable === false}
                className="flex items-center gap-2 px-8 py-2.5 rounded-xl font-medium text-white board-primary   transition-all shadow-lg   disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {saving ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <Save className="w-5 h-5" />
                )}
                {isEdit ? 'Save Changes' : 'Create Product'}
              </button>
            </div>
          </form>
        </motion.div>
      </div>
    </div>
  );
}
