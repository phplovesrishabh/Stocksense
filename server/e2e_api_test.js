require('dotenv').config();
const BASE_URL = 'http://localhost:3001/api/v1';

async function fetchJSON(endpoint, options = {}) {
  const res = await fetch(`${BASE_URL}${endpoint}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...options.headers
    }
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function run() {
  try {
    console.log('--- STARTING E2E API TESTS ---');

    const token = process.env.STOCKSENSE_ACCESS_TOKEN;
    if (!token) throw new Error('Set STOCKSENSE_ACCESS_TOKEN to a test manager session.');
    const headers = { Authorization: 'Bearer ' + token };

    // 2. Create Warehouse
    console.log('2. Creating Warehouse...');
    const whRes = await fetchJSON('/warehouses', {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'E2E Warehouse', location: 'Test Location' })
    });
    
    if (whRes.status !== 201 && whRes.status !== 200) {
      console.error('Failed to create warehouse', whRes.data);
      return;
    }
    const warehouse = whRes.data.data?.[0] || whRes.data.data;
    const warehouseId = warehouse?.id;
    console.log('✅ Warehouse created:', warehouseId);

    // 3. Create Product
    console.log('3. Creating Product...');
    const prodRes = await fetchJSON('/products', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        sku: 'E2E-' + Date.now(),
        name: 'E2E Test Product',
        category: 'Test',
        uom: 'Units',
        initial_stock: 0,
        min_threshold: 10,
        warehouse_id: warehouseId
      })
    });
    if (prodRes.status !== 201 && prodRes.status !== 200) {
      console.error('Failed to create product', prodRes.data);
      return;
    }
    const product = prodRes.data.data;
    const productId = product?.id;
    console.log('✅ Product created:', productId);

    // 4. Create Receipt
    console.log('4. Creating Receipt...');
    const recRes = await fetchJSON('/receipts', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        supplier_name: 'E2E Vendor',
        warehouse_id: warehouseId,
        items: [{ product_id: productId, quantity: 50 }]
      })
    });
    if (recRes.status !== 201 && recRes.status !== 200) {
      console.error('Failed to create receipt', recRes.data);
      return;
    }
    const receipt = recRes.data.data?.[0] || recRes.data.data;
    const receiptId = receipt?.id;
    console.log('✅ Receipt created:', receiptId);

    // 5. Progress Receipt Status
    console.log('5. Progressing Receipt...');
    await fetchJSON(`/receipts/${receiptId}/status`, { method: 'PUT', headers, body: JSON.stringify({ status: 'waiting' }) });
    await fetchJSON(`/receipts/${receiptId}/status`, { method: 'PUT', headers, body: JSON.stringify({ status: 'ready' }) });
    const doneRes = await fetchJSON(`/receipts/${receiptId}/validate`, { method: 'POST', headers });
    if (doneRes.status !== 200) {
      console.error('Failed to validate receipt:', doneRes.data);
      return;
    }
    console.log('✅ Receipt validated (Done)');

    // 6. Verify Stock
    console.log('6. Verifying Product Stock...');
    const checkProd = await fetchJSON(`/products`, { headers });
    const productDetails = checkProd.data.data.find(p => p.id === productId);
    const newStock = productDetails?.stock_levels?.find(s => s.warehouse_id === warehouseId)?.quantity || 0;
    
    if (newStock === 50) {
      console.log('✅ Stock verification passed: Quantity is 50');
    } else {
      console.error(`❌ Stock verification failed: Expected 50, got ${newStock}`);
    }

    // 7. Verify Ledger
    console.log('7. Verifying Ledger...');
    const ledgerRes = await fetchJSON('/ledger', { headers });
    const logs = ledgerRes.data.data || [];
    const hasLog = logs.some(l => l.actionType === 'STOCK_RECEIPT' && l.details?.receiptId === receiptId);
    if (hasLog) {
      console.log('✅ Ledger verification passed: Record found');
    } else {
      console.error('❌ Ledger verification failed: Record not found');
    }

    console.log('--- E2E API TESTS COMPLETE ---');

  } catch (err) {
    console.error('Test execution error:', err);
  }
}

run();
