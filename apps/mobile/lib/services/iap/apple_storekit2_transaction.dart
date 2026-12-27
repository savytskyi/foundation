class AppleStoreKit2Transaction {
  AppleStoreKit2Transaction({
    required this.transactionId,
    required this.originalTransactionId,
    required this.productId,
    this.purchaseDate,
    this.expirationDate,
    this.appAccountToken,
  });

  final String transactionId;
  final String originalTransactionId;
  final String productId;
  final DateTime? purchaseDate;
  final DateTime? expirationDate;
  final String? appAccountToken;

  DateTime get sortDate =>
      expirationDate ?? purchaseDate ?? DateTime.fromMillisecondsSinceEpoch(0);
}
