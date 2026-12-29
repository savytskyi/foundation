import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/config/theme.dart';

void expectInteractiveControlColors({
  required ThemeData theme,
  required Color outlineColor,
  required Color surfaceVariantColor,
}) {
  const selected = {WidgetState.selected};
  const unselected = <WidgetState>{};

  expect(
    theme.switchTheme.thumbColor?.resolve(selected),
    theme.colorScheme.onPrimary,
  );
  expect(theme.switchTheme.thumbColor?.resolve(unselected), outlineColor);
  expect(
    theme.switchTheme.trackColor?.resolve(selected),
    theme.colorScheme.primary,
  );
  expect(
    theme.switchTheme.trackColor?.resolve(unselected),
    surfaceVariantColor,
  );
  expect(
    theme.checkboxTheme.fillColor?.resolve(selected),
    theme.colorScheme.primary,
  );
  expect(
    theme.checkboxTheme.fillColor?.resolve(unselected),
    Colors.transparent,
  );
  expect(
    theme.radioTheme.fillColor?.resolve(selected),
    theme.colorScheme.primary,
  );
  expect(theme.radioTheme.fillColor?.resolve(unselected), outlineColor);
}

void main() {
  test('Light theme uses expected palette', () {
    final theme = AppTheme.lightTheme;

    expect(theme.brightness, Brightness.light);
    expect(theme.colorScheme.primary, AppTheme.primaryColor);
    expect(theme.scaffoldBackgroundColor, AppTheme.lightBackgroundColor);
    expect(theme.textTheme.bodyLarge?.color, AppTheme.lightOnSurfaceColor);
  });

  test('Dark theme uses expected palette', () {
    final theme = AppTheme.darkTheme;

    expect(theme.brightness, Brightness.dark);
    expect(theme.colorScheme.primary, AppTheme.darkPrimaryColor);
    expect(theme.scaffoldBackgroundColor, AppTheme.darkBackgroundColor);
    expect(theme.textTheme.bodyLarge?.color, AppTheme.darkOnSurfaceColor);
  });

  test('Interactive controls resolve light and dark state colors', () {
    expectInteractiveControlColors(
      theme: AppTheme.lightTheme,
      outlineColor: AppTheme.lightOutlineColor,
      surfaceVariantColor: AppTheme.lightSurfaceVariantColor,
    );
    expectInteractiveControlColors(
      theme: AppTheme.darkTheme,
      outlineColor: AppTheme.darkOutlineColor,
      surfaceVariantColor: AppTheme.darkSurfaceVariantColor,
    );
  });
}
