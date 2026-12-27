import 'package:flutter/foundation.dart'
    show TargetPlatform, debugDefaultTargetPlatformOverride;
import 'package:flutter_app/models/subscription_model.dart';
import 'package:flutter_app/services/api_client.dart';
import 'package:flutter_app/services/iap_service.dart';
import 'package:flutter_app/services/subscription_sync_service.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:in_app_purchase/in_app_purchase.dart';
import 'package:package_info_plus_platform_interface/package_info_data.dart';
import 'package:package_info_plus_platform_interface/package_info_platform_interface.dart';

import '../support/iap_fakes.dart';

class ThrowingPackageInfoPlatform extends PackageInfoPlatform {
  @override
  Future<PackageInfoData> getAll({String? baseUrl}) async {
    throw StateError('package info unavailable');
  }
}

class RecordingApiClient extends ApiClient {
  RecordingApiClient() : super(baseUrl: 'https://api.example.com');

  String? lastEndpoint;
  Map<String, dynamic>? lastData;

  @override
  Future<dynamic> post(String endpoint, {Map<String, dynamic>? data}) async {
    lastEndpoint = endpoint;
    lastData = data;
    return {'subscriptions': <dynamic>[]};
  }
}

class AvailableIAPService implements IAPService {
  AvailableIAPService(this.activeSubscriptions);

  final List<PurchaseDetails> activeSubscriptions;
  bool initializeCalled = false;

  @override
  int get accountGeneration => 0;

  @override
  bool get isAvailable => true;

  @override
  Future<bool> initialize() async {
    initializeCalled = true;
    return true;
  }

  @override
  List<PurchaseDetails> getActiveSubscriptions() => activeSubscriptions;

  @override
  Future<void> completeSyncedPurchases({
    Set<String> appleTransactionIds = const <String>{},
  }) async {}

  @override
  Future<void> refreshAndroidPurchases() async {}

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

PurchaseDetails _purchase({
  required String productId,
  required String verificationData,
}) {
  return PurchaseDetails(
    purchaseID: 'purchase-$productId',
    productID: productId,
    verificationData: PurchaseVerificationData(
      localVerificationData: 'local',
      serverVerificationData: verificationData,
      source: 'test',
    ),
    transactionDate: DateTime.utc(2026).millisecondsSinceEpoch.toString(),
    status: PurchaseStatus.purchased,
  );
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  late PackageInfoPlatform originalPackageInfoPlatform;

  setUp(() {
    originalPackageInfoPlatform = PackageInfoPlatform.instance;
    PackageInfoPlatform.instance = ThrowingPackageInfoPlatform();
    debugDefaultTargetPlatformOverride = TargetPlatform.android;
  });

  tearDown(() {
    PackageInfoPlatform.instance = originalPackageInfoPlatform;
    debugDefaultTargetPlatformOverride = null;
  });

  test('sends no Google purchases when the package name is unknown', () async {
    final apiClient = RecordingApiClient();
    final iapService = AvailableIAPService([
      _purchase(productId: 'credits', verificationData: 'token-123'),
    ]);
    final syncService = SubscriptionSyncService.test(
      apiClient: apiClient,
      iapService: iapService,
      appleStoreKit2Client: FakeAppleStoreKit2Client(),
    );

    await syncService.initialize();
    final subscriptions = await syncService.syncSubscriptions();

    expect(iapService.initializeCalled, isTrue);
    expect(syncService.isInitialized, isTrue);
    expect(subscriptions, isA<List<Subscription>>());
    expect(
      apiClient.lastEndpoint,
      '/api/subscriptions/sync-iap-subscriptions/',
    );
    expect(apiClient.lastData, isNot(contains('googleProducts')));
  });
}
