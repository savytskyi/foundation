import 'package:flutter/foundation.dart' show visibleForTesting;
import 'package:flutter_app/services/iap/apple_storekit2_transaction.dart';
import 'package:flutter_app/utils/app_logger.dart';
import 'package:in_app_purchase/in_app_purchase.dart';
import 'package:in_app_purchase_storekit/in_app_purchase_storekit.dart';
import 'package:in_app_purchase_storekit/store_kit_2_wrappers.dart';

abstract class AppleStoreKit2Client {
  static AppleStoreKit2Client instance = InAppPurchaseAppleStoreKit2Client();

  @visibleForTesting
  static void setInstance(AppleStoreKit2Client client) {
    instance = client;
  }

  @visibleForTesting
  static void resetInstance() {
    instance = InAppPurchaseAppleStoreKit2Client();
  }

  Future<bool> enableStoreKit2();

  Future<void> syncStore();

  Future<List<AppleStoreKit2Transaction>> getTransactions();

  /// Paid for, but not yet confirmed to the App Store as delivered.
  Future<List<AppleStoreKit2Transaction>> getUnfinishedTransactions();

  /// Tells the App Store that the purchase was delivered.
  Future<void> finishTransaction(String transactionId);
}

class InAppPurchaseAppleStoreKit2Client implements AppleStoreKit2Client {
  @override
  Future<bool> enableStoreKit2() async {
    try {
      // ignore: deprecated_member_use
      return await InAppPurchaseStoreKitPlatform.enableStoreKit2();
      // coverage:ignore-start
    } catch (e) {
      AppLogger.logError('AppleStoreKit2Client.enableStoreKit2', e);
      return false;
    }
    // coverage:ignore-end
  }

  @override
  Future<void> syncStore() async {
    final addition = InAppPurchase.instance
        .getPlatformAddition<InAppPurchaseStoreKitPlatformAddition>();
    await addition.sync();
  }

  @override
  Future<List<AppleStoreKit2Transaction>> getTransactions() async {
    final transactions = await SK2Transaction.transactions();
    return transactions.map(_mapTransaction).toList();
  }

  @override
  Future<List<AppleStoreKit2Transaction>> getUnfinishedTransactions() async {
    final transactions = await SK2Transaction.unfinishedTransactions();
    return transactions.map(_mapTransaction).toList();
  }

  @override
  Future<void> finishTransaction(String transactionId) =>
      SK2Transaction.finish(int.parse(transactionId));

  AppleStoreKit2Transaction _mapTransaction(SK2Transaction transaction) {
    return AppleStoreKit2Transaction(
      transactionId: transaction.id,
      originalTransactionId: transaction.originalId,
      productId: transaction.productId,
      purchaseDate: _parseDate(transaction.purchaseDate),
      expirationDate: _parseDate(transaction.expirationDate),
      appAccountToken: _normalizeString(transaction.appAccountToken),
    );
  }

  DateTime? _parseDate(String? rawValue) {
    final normalized = _normalizeString(rawValue);
    if (normalized == null) {
      return null;
    }

    return DateTime.tryParse(normalized);
  }

  String? _normalizeString(String? value) {
    final trimmed = value?.trim();
    if (trimmed == null || trimmed.isEmpty) {
      return null;
    }

    return trimmed;
  }
}
