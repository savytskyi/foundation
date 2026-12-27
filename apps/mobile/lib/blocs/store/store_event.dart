import 'package:equatable/equatable.dart';

abstract class StoreEvent extends Equatable {
  const StoreEvent();

  // coverage:ignore-start
  @override
  List<Object?> get props => [];
  // coverage:ignore-end
}

class StoreLoadRequested extends StoreEvent {
  final String userId;

  const StoreLoadRequested(this.userId);

  @override
  List<Object?> get props => [userId];
}

class StoreRefreshRequested extends StoreEvent {
  final String userId;

  const StoreRefreshRequested(this.userId);

  @override
  List<Object?> get props => [userId];
}

class StorePurchaseRequested extends StoreEvent {
  final String productId;
  final String userId;

  const StorePurchaseRequested({required this.productId, required this.userId});

  @override
  List<Object?> get props => [productId, userId];
}

/// Forgets the credits and purchases of the user who signed out.
class StoreResetRequested extends StoreEvent {
  const StoreResetRequested();
}
