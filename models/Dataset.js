const mongoose = require('mongoose');

const datasetSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    originalFilename: String,
    fileType: String,
    rowCount: Number,
    columnCount: Number,
    columns: [String],
    columnMapping: mongoose.Schema.Types.Mixed,
    status: {
      type: String,
      enum: ['uploaded', 'processing', 'ready', 'failed'],
      default: 'uploaded',
    },
    errorMessage: String,
    etlSummary: mongoose.Schema.Types.Mixed,
    analytics: mongoose.Schema.Types.Mixed,
    sampleRows: [mongoose.Schema.Types.Mixed],
  },
  { timestamps: true }
);

module.exports = mongoose.model('Dataset', datasetSchema);
