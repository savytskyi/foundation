import 'package:equatable/equatable.dart';
import 'package:flutter_app/models/product_model.dart';

abstract class StoreState extends Equatable {
  const StoreState();

  @override
  List<Object?> get props => [];
}

class StoreInitial extends StoreState {}

class StoreLoading extends StoreState {}

class StoreLoaded extends StoreState {
  final List<Product> products;
  final int userCredits;
  final bool hasPremiumPack;

  const StoreLoaded({
    required this.products,
    required this.userCredits,
    required this.hasPremiumPack,
  });

  @override
  List<Object?> get props => [products, userCredits, hasPremiumPack];

  StoreLoaded copyWith({
    List<Product>? products,
    int? userCredits,
    bool? hasPremiumPack,
  }) {
    return StoreLoaded(
      products: products ?? this.products,
      userCredits: userCredits ?? this.userCredits,
      hasPremiumPack: hasPremiumPack ?? this.hasPremiumPack,
    );
  }
}

class StorePurchasing extends StoreState {
  final List<Product> products;
  final int userCredits;
  final bool hasPremiumPack;
  final String productId;

  const StorePurchasing({
    required this.products,
    required this.userCredits,
    required this.hasPremiumPack,
    required this.productId,
  });

  @override
  List<Object?> get props => [products, userCredits, hasPremiumPack, productId];
}

class StoreError extends StoreState {
  final String message;

  const StoreError(this.message);

  @override
  List<Object?> get props => [message];
}
