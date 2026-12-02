require('dotenv').config({ path: '../server/.env' });

async function testDashboard() {
  try {
    const token = process.env.STOCKSENSE_ACCESS_TOKEN;
    if (!token) throw new Error('Set STOCKSENSE_ACCESS_TOKEN to a valid test session.');
    
    const dashRes = await fetch('http://localhost:3001/api/v1/dashboard', {
      headers: { Authorization: `Bearer ${token}` }
    });
    const dashData = await dashRes.json();
    console.log("Dashboard response:", JSON.stringify(dashData, null, 2));
  } catch (err) {
    console.error(err);
  }
}
testDashboard();
