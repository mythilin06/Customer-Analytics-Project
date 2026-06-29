const mongoose = require('mongoose');

const transactionSchema = new mongoose.Schema(
  {
    datasetId: { type: mongoose.Schema.Types.ObjectId, ref: 'Dataset', index: true },
    customerId: { type: String, index: true },
    amount: Number,
    quantity: Number,
    category: String,
    region: String,
    tenure: Number,
    monthlyCharges: Number,
    totalCharges: Number,
    contract: String,
    paymentMethod: String,
    internetService: String,
    churn: { type: Number, default: 0 },
    segment: { type: Number, default: null },
    churnProbability: { type: Number, default: null },
    raw: mongoose.Schema.Types.Mixed,
  },
  { timestamps: true }
);

transactionSchema.index({ datasetId: 1, customerId: 1 });

module.exports = mongoose.model('Transaction', transactionSchema);
