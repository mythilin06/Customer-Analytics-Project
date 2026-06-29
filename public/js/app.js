const API = '';

let selectedDatasetId = null;
let charts = {};

const $ = (sel) => document.querySelector(sel);

function showToast(msg, isError = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.toggle('error', isError);
  t.classList.remove('hidden');
  setTimeout(() => t.classList.add('hidden'), 4000);
}

async function checkHealth() {
  try {
    const res = await fetch(`${API}/api/health`);
    const data = await res.json();
    const el = $('#mongoStatus');
    el.textContent = data.mongo ? 'MongoDB online' : 'MongoDB offline';
    el.classList.toggle('online', data.mongo);
  } catch {
    $('#mongoStatus').textContent = 'Server offline';
  }
}

async function loadDefaultDatasetId() {
  try {
    const res = await fetch(`${API}/api/seed/default`);
    if (res.ok) {
      const data = await res.json();
      return data.datasetId || null;
    }
  } catch (_) {
    /* ignore */
  }
  return null;
}

let pollingTimeout = null;
let loadedDashboardFor = null;

async function loadDatasets() {
  // Clear any pending polling timeout
  if (pollingTimeout) {
    clearTimeout(pollingTimeout);
    pollingTimeout = null;
  }

  const res = await fetch(`${API}/api/datasets`);
  const datasets = await res.json();
  const list = $('#datasetList');
  list.innerHTML = '';

  if (!datasets.length) {
    list.innerHTML = '<li class="hint">No datasets yet</li>';
    return;
  }

  if (!selectedDatasetId) {
    const defaultId = await loadDefaultDatasetId();
    const preferred =
      datasets.find((d) => d._id === defaultId) ||
      datasets.find((d) => d.name?.includes('Customer Sales')) ||
      datasets.find((d) => d.status === 'ready');
    if (preferred) selectedDatasetId = preferred._id;
  }

  datasets.forEach((ds) => {
    const li = document.createElement('li');
    li.className = `dataset-item${ds._id === selectedDatasetId ? ' active' : ''}`;
    li.dataset.id = ds._id;
    li.innerHTML = `
      <div class="dataset-info">
        <span class="name">${escapeHtml(ds.name)}</span>
        <span class="meta">${ds.rowCount ?? '—'} rows · <span class="status-badge ${ds.status}">${ds.status}</span></span>
      </div>
      <button class="btn-delete" title="Delete dataset">🗑</button>
    `;
    const infoDiv = li.querySelector('.dataset-info');
    infoDiv.addEventListener('click', () => selectDataset(ds._id));

    const deleteBtn = li.querySelector('.btn-delete');
    deleteBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      deleteDataset(ds._id, ds.name);
    });

    list.appendChild(li);
  });

  const processing = datasets.find((d) => d.status === 'processing');
  if (processing) {
    if (!selectedDatasetId) selectedDatasetId = processing._id;
    // Set up polling only if still processing
    pollingTimeout = setTimeout(loadDatasets, 3000);
  }

  if (selectedDatasetId) {
    const current = datasets.find((d) => d._id === selectedDatasetId);
    if (current?.status === 'processing') {
      // Hide dashboard during processing
      $('#emptyState').classList.add('hidden');
      $('#dashboard').classList.add('hidden');
      $('#processingBanner').classList.remove('hidden');
      $('#viewTitle').textContent = current.name;
      $('#viewSubtitle').textContent = 'Running ETL pipeline and ML models…';
    } else if (current?.status === 'ready') {
      // Show dashboard only when ready, and only load it once per dataset
      $('#processingBanner').classList.add('hidden');
      if (loadedDashboardFor !== selectedDatasetId) {
        loadedDashboardFor = selectedDatasetId;
        loadDashboard(selectedDatasetId);
      }
    } else if (current?.status === 'failed') {
      $('#processingBanner').classList.add('hidden');
      $('#dashboard').classList.add('hidden');
      $('#emptyState').classList.remove('hidden');
      showToast(current.errorMessage || 'Processing failed', true);
    }
  } else if (!processing) {
    // No processing and no selected dataset
    $('#processingBanner').classList.add('hidden');
  }
}

function escapeHtml(s) {
  const d = document.createElement('div');
  d.textContent = s;
  return d.innerHTML;
}

async function selectDataset(id) {
  selectedDatasetId = id;
  loadedDashboardFor = null;  // Reset dashboard loader when switching datasets
  await loadDatasets();
  const ds = await (await fetch(`${API}/api/datasets/${id}`)).json();
  if (ds.status === 'ready') {
    await loadDashboard(id);
  } else if (ds.status === 'processing') {
    $('#emptyState').classList.add('hidden');
    $('#dashboard').classList.add('hidden');
    $('#processingBanner').classList.remove('hidden');
    $('#viewTitle').textContent = ds.name;
    $('#viewSubtitle').textContent = 'Processing your dataset…';
  }
}

async function deleteDataset(id, name) {
  if (!confirm(`Delete "${escapeHtml(name)}"? This cannot be undone.`)) {
    return;
  }

  try {
    const res = await fetch(`${API}/api/datasets/${id}`, { method: 'DELETE' });
    if (!res.ok) throw new Error('Delete failed');

    // Clear selection if deleted dataset was selected
    if (selectedDatasetId === id) {
      selectedDatasetId = null;
      loadedDashboardFor = null;
    }

    showToast(`Dataset deleted: ${name}`);
    await loadDatasets();
  } catch (err) {
    showToast(`Failed to delete dataset: ${err.message}`, true);
  }
}

async function uploadFile(file) {
  const form = new FormData();
  form.append('dataset', file);
  $('#processingBanner').classList.remove('hidden');

  const res = await fetch(`${API}/api/datasets/upload`, {
    method: 'POST',
    body: form,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Upload failed');

  selectedDatasetId = data.datasetId;
  showToast('Dataset uploaded. ETL and models running…');
  await loadDatasets();
}

async function loadDashboard(id) {
  const res = await fetch(`${API}/api/datasets/${id}/dashboard`);
  if (!res.ok) {
    showToast('Could not load dashboard', true);
    return;
  }
  const data = await res.json();

  $('#emptyState').classList.add('hidden');
  $('#dashboard').classList.remove('hidden');
  $('#viewTitle').textContent = data.dataset.name;
  $('#viewSubtitle').textContent = `${data.stats.totalRecords} transactions · ${data.dataset.originalFilename || ''}`;

  $('#kpiTotal').textContent = data.stats.totalRecords.toLocaleString();
  $('#kpiChurnRate').textContent = `${data.stats.churnRate.toFixed(1)}%`;
  $('#kpiAccuracy').textContent =
    data.stats.modelAccuracy != null ? `${data.stats.modelAccuracy}%` : 'N/A';
  $('#kpiHighRisk').textContent =
    data.analytics?.churn?.high_risk_count ?? '—';

  $('#etlSummary').textContent = JSON.stringify(data.etlSummary, null, 2);
  $('#columnMapping').textContent = JSON.stringify(data.dataset.columnMapping, null, 2);

  renderInsights(data);
  renderCharts(data);
}

function renderInsights(data) {
  const ul = $('#insightsList');
  ul.innerHTML = '';
  const insights = [];

  const acc = data.analytics?.churn?.accuracy;
  if (acc != null && acc >= 85) {
    insights.push(`Churn model achieved ${acc}% accuracy (target: 85%+).`);
  } else if (acc != null) {
    insights.push(`Churn model accuracy: ${acc}%. Add labeled churn column for better results.`);
  }

  const segs = data.analytics?.segmentation?.segments || [];
  if (segs.length) {
    const highChurn = [...segs].sort((a, b) => b.churn_rate - a.churn_rate)[0];
    insights.push(
      `Segment ${highChurn.segment} has highest churn (${highChurn.churn_rate.toFixed(1)}%) — prioritize retention.`
    );
  }

  if (data.stats.churnRate > 20) {
    insights.push('Overall churn exceeds 20%. Consider loyalty programs and contract upgrades.');
  } else {
    insights.push('Churn within manageable range. Monitor high-risk probability bucket.');
  }

  insights.push(
    `Processed ${data.stats.totalRecords}+ customer records through automated ETL.`
  );

  insights.forEach((text) => {
    const li = document.createElement('li');
    li.textContent = text;
    ul.appendChild(li);
  });
}

function destroyChart(key) {
  if (charts[key]) {
    charts[key].destroy();
    delete charts[key];
  }
}

function renderCharts(data) {
  const segLabels = (data.segments || []).map((s) => `Segment ${s._id}`);
  const segCounts = (data.segments || []).map((s) => s.count);

  destroyChart('segments');
  charts.segments = new Chart($('#chartSegments'), {
    type: 'doughnut',
    data: {
      labels: segLabels.length ? segLabels : ['No data'],
      datasets: [
        {
          data: segCounts.length ? segCounts : [1],
          backgroundColor: ['#3b82f6', '#8b5cf6', '#22c55e', '#f59e0b', '#ef4444'],
        },
      ],
    },
    options: { plugins: { legend: { position: 'bottom', labels: { color: '#8b9cb3' } } } },
  });

  const riskLabels = ['0–25%', '25–50%', '50–75%', '75–100%'];
  const riskMap = { 0: 0, 1: 0, 2: 0, 3: 0 };
  (data.riskBuckets || []).forEach((b) => {
    const idx = [0, 0.25, 0.5, 0.75].indexOf(b._id);
    if (idx >= 0) riskMap[idx] = b.count;
  });

  destroyChart('risk');
  charts.risk = new Chart($('#chartRisk'), {
    type: 'bar',
    data: {
      labels: riskLabels,
      datasets: [
        {
          label: 'Customers',
          data: Object.values(riskMap),
          backgroundColor: '#3b82f6',
        },
      ],
    },
    options: {
      scales: {
        x: { ticks: { color: '#8b9cb3' }, grid: { color: '#2d3a4f' } },
        y: { ticks: { color: '#8b9cb3' }, grid: { color: '#2d3a4f' } },
      },
      plugins: { legend: { display: false } },
    },
  });

  const regions = data.byRegion || [];
  destroyChart('region');
  charts.region = new Chart($('#chartRegion'), {
    type: 'bar',
    data: {
      labels: regions.map((r) => r._id),
      datasets: [
        {
          label: 'Churn rate %',
          data: regions.map((r) => (r.churnRate * 100).toFixed(1)),
          backgroundColor: '#6366f1',
        },
      ],
    },
    options: {
      scales: {
        x: { ticks: { color: '#8b9cb3' }, grid: { color: '#2d3a4f' } },
        y: { ticks: { color: '#8b9cb3' }, grid: { color: '#2d3a4f' } },
      },
      plugins: { legend: { labels: { color: '#8b9cb3' } } },
    },
  });
}

$('#btnInsertDataset').addEventListener('click', () => $('#fileInput').click());

$('#fileInput').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    await uploadFile(file);
  } catch (err) {
    showToast(err.message, true);
    $('#processingBanner').classList.add('hidden');
  }
  e.target.value = '';
});

$('#btnRefresh').addEventListener('click', () => {
  loadDatasets();
  if (selectedDatasetId) loadDashboard(selectedDatasetId);
});

checkHealth();
loadDatasets();
