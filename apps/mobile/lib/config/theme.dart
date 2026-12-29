// lib/config/theme.dart
import 'package:flutter/material.dart';

class AppTheme {
  // ==========================================================================
  // COLORS - Base color palette
  // ==========================================================================

  // Primary colors - Main brand colors used throughout the app
  static const Color primaryColor = Color(0xFF225740); // Main primary color
  static const Color onPrimaryColor = Color(
    0xFFFFFFFF,
  ); // Text/icons on primary color
  static const Color primaryContainerColor = Color(
    0xFFE0EDDF,
  ); // Container using primary color
  static const Color onPrimaryContainerColor = Color(
    0xFF193B2D,
  ); // Text/icons on primary container

  static const darkPrimaryColor = Color(0xFFB7E2BE);
  static const darkOnPrimaryColor = Color(0xFF192B20);
  static const darkPrimaryContainerColor = Color(0xFF2A4534);
  static const darkOnPrimaryContainerColor = Color(0xFFDBF0DE);
  static const featureColor = Color(0xFF162D24);
  static const darkFeatureColor = Color(0xFF213D30);
  static const onFeatureColor = Color(0xFFF7FAF1);
  static const featureMutedColor = Color(0xFFBACDC0);
  static const highlightColor = Color(0xFFD9F58F);
  static const onHighlightColor = Color(0xFF213520);
  static const darkWarmColor = Color(0xFF493D28);

  // Secondary colors - Supporting colors for accents and highlights
  static const Color secondaryColor = Color(
    0xFF526258,
  ); // Secondary brand color
  static const Color onSecondaryColor = Color(
    0xFFFFFFFF,
  ); // Text/icons on secondary color
  static const Color secondaryContainerColor = Color(
    0xFFEBEEE6,
  ); // Container using secondary color
  static const Color onSecondaryContainerColor = Color(
    0xFF314238,
  ); // Text/icons on secondary container

  // Tertiary colors - Additional accent colors for variety
  static const Color tertiaryColor = Color(0xFF735B2D); // Tertiary accent color
  static const Color onTertiaryColor = Color(
    0xFFFFFFFF,
  ); // Text/icons on tertiary color
  static const Color tertiaryContainerColor = Color(
    0xFFF4E9D1,
  ); // Container using tertiary color
  static const Color onTertiaryContainerColor = Color(
    0xFF4D3D20,
  ); // Text/icons on tertiary container

  // Error colors - Used for error states, warnings, and destructive actions
  static const Color errorColor = Color(0xFFA3313A); // Main error color
  static const Color onErrorColor = Color(
    0xFFFFFFFF,
  ); // Text/icons on error color
  static const Color errorContainerColor = Color(
    0xFFF9E5E6,
  ); // Error container background
  static const Color onErrorContainerColor = Color(
    0xFF761E27,
  ); // Text/icons on error container

  // Surface colors - Background colors for different UI surfaces
  static const Color lightSurfaceColor = Color(
    0xFFFFFFFF,
  ); // Light theme surface background
  static const Color darkSurfaceColor = Color(
    0xFF19271F,
  ); // Dark theme surface background
  static const Color lightOnSurfaceColor = Color(
    0xFF19251E,
  ); // Text/icons on light surface
  static const Color darkOnSurfaceColor = Color(
    0xFFF1F6EC,
  ); // Text/icons on dark surface

  // Surface variant colors - Alternative surface colors for cards, dialogs
  static const Color lightSurfaceVariantColor = Color(
    0xFFEBEEE6,
  ); // Light theme surface variant
  static const Color darkSurfaceVariantColor = Color(
    0xFF25362C,
  ); // Dark theme surface variant
  static const Color lightOnSurfaceVariantColor = Color(
    0xFF526258,
  ); // Text/icons on light surface variant
  static const Color darkOnSurfaceVariantColor = Color(
    0xFFB2C4B7,
  ); // Text/icons on dark surface variant

  // Outline colors - Used for borders, dividers, and separators
  static const Color lightOutlineColor = Color(
    0xFF77877B,
  ); // Light theme outline color
  static const Color darkOutlineColor = Color(
    0xFF8EA396,
  ); // Dark theme outline color
  static const Color lightOutlineVariantColor = Color(
    0xFFD7DFD4,
  ); // Light theme outline variant
  static const Color darkOutlineVariantColor = Color(
    0xFF35483D,
  ); // Dark theme outline variant

  // Background colors - Main app background colors
  static const Color lightBackgroundColor = Color(
    0xFFF4F4ED,
  ); // Light theme background
  static const Color darkBackgroundColor = Color(
    0xFF111A15,
  ); // Dark theme background
  static const Color lightOnBackgroundColor = Color(
    0xFF19251E,
  ); // Text/icons on light background
  static const Color darkOnBackgroundColor = Color(
    0xFFF1F6EC,
  ); // Text/icons on dark background

  // Inverse colors - Used for high contrast elements like snackbars
  static const Color lightInverseSurfaceColor = Color(
    0xFF162D24,
  ); // Light theme inverse surface
  static const Color darkInverseSurfaceColor = Color(
    0xFFE0EDDF,
  ); // Dark theme inverse surface
  static const Color lightOnInverseSurfaceColor = Color(
    0xFFF7FAF1,
  ); // Text on light inverse surface
  static const Color darkOnInverseSurfaceColor = Color(
    0xFF19251E,
  ); // Text on dark inverse surface
  static const Color lightInversePrimaryColor = Color(
    0xFFB7E2BE,
  ); // Primary color on inverse surface
  static const Color darkInversePrimaryColor = Color(
    0xFF225740,
  ); // Primary color on inverse surface

  // Shadow and overlay colors
  static const Color shadowColor = Color(
    0xFF000000,
  ); // Shadow color for elevation
  static const Color surfaceTintColor = Color(
    0xFF225740,
  ); // Tint color for elevated surfaces

  // ==========================================================================
  // TEXT THEMES - Typography scale with all text styles
  // ==========================================================================

  static const TextTheme lightTextTheme = TextTheme(
    // Display styles - Largest text, used for hero content
    displayLarge: TextStyle(
      fontSize: 48,
      fontWeight: FontWeight.w800,
      letterSpacing: -1.9,
      height: 1.08,
      color: lightOnSurfaceColor,
    ),
    displayMedium: TextStyle(
      fontSize: 40,
      fontWeight: FontWeight.w800,
      letterSpacing: -1.65,
      height: 1.12,
      color: lightOnSurfaceColor,
    ),
    displaySmall: TextStyle(
      fontSize: 34,
      fontWeight: FontWeight.w800,
      letterSpacing: -1.4,
      height: 1.16,
      color: lightOnSurfaceColor,
    ),

    // Headline styles - High-emphasis text, shorter than display
    headlineLarge: TextStyle(
      fontSize: 32,
      fontWeight: FontWeight.w800,
      letterSpacing: -1.25,
      height: 1.18,
      color: lightOnSurfaceColor,
    ),
    headlineMedium: TextStyle(
      fontSize: 28,
      fontWeight: FontWeight.w700,
      letterSpacing: -0.75,
      height: 1.2,
      color: lightOnSurfaceColor,
    ),
    headlineSmall: TextStyle(
      fontSize: 24,
      fontWeight: FontWeight.w700,
      letterSpacing: -0.6,
      height: 1.25,
      color: lightOnSurfaceColor,
    ),

    // Title styles - Medium-emphasis text, shorter than headline
    titleLarge: TextStyle(
      fontSize: 22,
      fontWeight: FontWeight.w700,
      letterSpacing: -0.45,
      height: 1.25,
      color: lightOnSurfaceColor,
    ),
    titleMedium: TextStyle(
      fontSize: 16,
      fontWeight: FontWeight.w600,
      letterSpacing: 0,
      height: 1.38,
      color: lightOnSurfaceColor,
    ),
    titleSmall: TextStyle(
      fontSize: 14,
      fontWeight: FontWeight.w600,
      letterSpacing: 0,
      height: 1.38,
      color: lightOnSurfaceColor,
    ),

    // Body styles - Main text content
    bodyLarge: TextStyle(
      // Large body text (16sp) - Main content
      fontSize: 16,
      fontWeight: FontWeight.w400,
      letterSpacing: 0.5,
      height: 1.50,
      color: lightOnSurfaceColor,
    ),
    bodyMedium: TextStyle(
      // Medium body text (14sp) - Default body text
      fontSize: 14,
      fontWeight: FontWeight.w400,
      letterSpacing: 0.25,
      height: 1.43,
      color: lightOnSurfaceColor,
    ),
    bodySmall: TextStyle(
      // Small body text (12sp) - Captions, helper text
      fontSize: 12,
      fontWeight: FontWeight.w400,
      letterSpacing: 0.4,
      height: 1.33,
      color: lightOnSurfaceColor,
    ),

    // Label styles - Used for buttons, chips, tabs, and other interactive elements
    labelLarge: TextStyle(
      // Large label (14sp) - Used for prominent buttons
      fontSize: 14,
      fontWeight: FontWeight.w500,
      letterSpacing: 0.1,
      height: 1.43,
      color: lightOnSurfaceColor,
    ),
    labelMedium: TextStyle(
      // Medium label (12sp) - Used for filter chips
      fontSize: 12,
      fontWeight: FontWeight.w500,
      letterSpacing: 0.5,
      height: 1.33,
      color: lightOnSurfaceColor,
    ),
    labelSmall: TextStyle(
      // Small label (11sp) - Used for overline text
      fontSize: 11,
      fontWeight: FontWeight.w500,
      letterSpacing: 0.5,
      height: 1.45,
      color: lightOnSurfaceColor,
    ),
  );

  static const TextTheme darkTextTheme = TextTheme(
    // Display styles - Largest text, used for hero content
    displayLarge: TextStyle(
      fontSize: 48,
      fontWeight: FontWeight.w800,
      letterSpacing: -1.9,
      height: 1.08,
      color: darkOnSurfaceColor,
    ),
    displayMedium: TextStyle(
      fontSize: 40,
      fontWeight: FontWeight.w800,
      letterSpacing: -1.65,
      height: 1.12,
      color: darkOnSurfaceColor,
    ),
    displaySmall: TextStyle(
      fontSize: 34,
      fontWeight: FontWeight.w800,
      letterSpacing: -1.4,
      height: 1.16,
      color: darkOnSurfaceColor,
    ),

    // Headline styles - High-emphasis text, shorter than display
    headlineLarge: TextStyle(
      fontSize: 32,
      fontWeight: FontWeight.w800,
      letterSpacing: -1.25,
      height: 1.18,
      color: darkOnSurfaceColor,
    ),
    headlineMedium: TextStyle(
      fontSize: 28,
      fontWeight: FontWeight.w700,
      letterSpacing: -0.75,
      height: 1.2,
      color: darkOnSurfaceColor,
    ),
    headlineSmall: TextStyle(
      fontSize: 24,
      fontWeight: FontWeight.w700,
      letterSpacing: -0.6,
      height: 1.25,
      color: darkOnSurfaceColor,
    ),

    // Title styles - Medium-emphasis text, shorter than headline
    titleLarge: TextStyle(
      fontSize: 22,
      fontWeight: FontWeight.w700,
      letterSpacing: -0.45,
      height: 1.25,
      color: darkOnSurfaceColor,
    ),
    titleMedium: TextStyle(
      fontSize: 16,
      fontWeight: FontWeight.w600,
      letterSpacing: 0,
      height: 1.38,
      color: darkOnSurfaceColor,
    ),
    titleSmall: TextStyle(
      fontSize: 14,
      fontWeight: FontWeight.w600,
      letterSpacing: 0,
      height: 1.38,
      color: darkOnSurfaceColor,
    ),

    // Body styles - Main text content
    bodyLarge: TextStyle(
      // Large body text (16sp) - Main content
      fontSize: 16,
      fontWeight: FontWeight.w400,
      letterSpacing: 0.5,
      height: 1.50,
      color: darkOnSurfaceColor,
    ),
    bodyMedium: TextStyle(
      // Medium body text (14sp) - Default body text
      fontSize: 14,
      fontWeight: FontWeight.w400,
      letterSpacing: 0.25,
      height: 1.43,
      color: darkOnSurfaceColor,
    ),
    bodySmall: TextStyle(
      // Small body text (12sp) - Captions, helper text
      fontSize: 12,
      fontWeight: FontWeight.w400,
      letterSpacing: 0.4,
      height: 1.33,
      color: darkOnSurfaceColor,
    ),

    // Label styles - Used for buttons, chips, tabs, and other interactive elements
    labelLarge: TextStyle(
      // Large label (14sp) - Used for prominent buttons
      fontSize: 14,
      fontWeight: FontWeight.w500,
      letterSpacing: 0.1,
      height: 1.43,
      color: darkOnSurfaceColor,
    ),
    labelMedium: TextStyle(
      // Medium label (12sp) - Used for filter chips
      fontSize: 12,
      fontWeight: FontWeight.w500,
      letterSpacing: 0.5,
      height: 1.33,
      color: darkOnSurfaceColor,
    ),
    labelSmall: TextStyle(
      // Small label (11sp) - Used for overline text
      fontSize: 11,
      fontWeight: FontWeight.w500,
      letterSpacing: 0.5,
      height: 1.45,
      color: darkOnSurfaceColor,
    ),
  );

  // ==========================================================================
  // DARK THEME - Complete dark theme configuration
  // ==========================================================================

  static final ThemeData darkTheme = ThemeData(
    // Core theme properties
    useMaterial3: true, // Enable Material 3 design system
    brightness: Brightness.dark, // Dark theme brightness
    // Color scheme - All colors for dark theme
    colorScheme: const ColorScheme.dark(
      // Primary colors
      primary: darkPrimaryColor, // Main primary color
      onPrimary: darkOnPrimaryColor, // Text/icons on primary
      primaryContainer:
          darkPrimaryContainerColor, // Primary container background
      onPrimaryContainer:
          darkOnPrimaryContainerColor, // Text/icons on primary container
      // Secondary colors
      secondary: darkOnSurfaceVariantColor, // Secondary accent color
      onSecondary: darkBackgroundColor, // Text/icons on secondary
      secondaryContainer:
          darkSurfaceVariantColor, // Secondary container background
      onSecondaryContainer:
          darkOnSurfaceColor, // Text/icons on secondary container
      // Tertiary colors
      tertiary: tertiaryColor, // Tertiary accent color
      onTertiary: onTertiaryColor, // Text/icons on tertiary
      tertiaryContainer: darkWarmColor, // Tertiary container background
      onTertiaryContainer:
          onTertiaryContainerColor, // Text/icons on tertiary container
      // Error colors
      error: errorColor, // Error color for warnings/errors
      onError: onErrorColor, // Text/icons on error color
      errorContainer: errorContainerColor, // Error container background
      onErrorContainer: onErrorContainerColor, // Text/icons on error container
      // Surface colors
      surface: darkSurfaceColor, // Main surface background
      onSurface: darkOnSurfaceColor, // Text/icons on surface
      surfaceContainerHighest:
          darkSurfaceVariantColor, // Alternative surface color (replaces surfaceVariant)
      onSurfaceVariant:
          darkOnSurfaceVariantColor, // Text/icons on surface variant
      // Outline colors
      outline: darkOutlineColor, // Border and divider color
      outlineVariant: darkOutlineVariantColor, // Alternative outline color
      // Inverse colors
      inverseSurface:
          darkInverseSurfaceColor, // Inverse surface (like snackbar)
      onInverseSurface: darkOnInverseSurfaceColor, // Text on inverse surface
      inversePrimary:
          darkInversePrimaryColor, // Primary color on inverse surface
      // Shadow and surface tint
      shadow: shadowColor, // Shadow color for elevation
      surfaceTint: surfaceTintColor, // Tint for elevated surfaces
    ),

    // Main app background color
    scaffoldBackgroundColor:
        darkBackgroundColor, // Background color for Scaffold
    // App bar styling
    appBarTheme: const AppBarTheme(
      backgroundColor: darkBackgroundColor, // App bar background color
      foregroundColor: darkOnSurfaceColor, // App bar text/icon color
      elevation: 0, // App bar elevation (shadow)
      surfaceTintColor: surfaceTintColor, // App bar surface tint
      shadowColor: shadowColor, // App bar shadow color
      scrolledUnderElevation: 0, // Preserve the matte bar when scrolled under
      titleTextStyle: TextStyle(
        // App bar title text style
        fontSize: 21,
        fontWeight: FontWeight.w700,
        color: darkOnSurfaceColor,
      ),
    ),

    // Text theme
    textTheme: darkTextTheme, // Apply dark text theme
    primaryTextTheme: darkTextTheme, // Primary text theme
    // Button themes
    elevatedButtonTheme: ElevatedButtonThemeData(
      // Elevated button styling
      style: ElevatedButton.styleFrom(
        backgroundColor: darkPrimaryColor, // Button background color
        foregroundColor: darkOnPrimaryColor, // Button text/icon color
        disabledBackgroundColor: darkOnSurfaceColor.withValues(
          alpha: 0.12,
        ), // Disabled background
        disabledForegroundColor: darkOnSurfaceColor.withValues(
          alpha: 0.38,
        ), // Disabled text color
        elevation: 0, // Button elevation
        shadowColor: shadowColor, // Button shadow color
        surfaceTintColor: surfaceTintColor, // Button surface tint
        padding: const EdgeInsets.symmetric(
          horizontal: 24,
          vertical: 8,
        ), // Button padding
        minimumSize: const Size(64, 48), // Minimum button size
        maximumSize: Size.infinite, // Maximum button size
        shape: RoundedRectangleBorder(
          // Button shape
          borderRadius: BorderRadius.circular(20), // Button border radius
        ),
        textStyle: const TextStyle(
          // Button text style
          fontSize: 14,
          fontWeight: FontWeight.w500,
          letterSpacing: 0.1,
        ),
      ),
    ),

    filledButtonTheme: FilledButtonThemeData(
      // Filled button styling
      style: FilledButton.styleFrom(
        backgroundColor: darkPrimaryColor, // Button background
        foregroundColor: darkOnPrimaryColor, // Button text color
        disabledBackgroundColor: darkOnSurfaceColor.withValues(alpha: 0.12),
        disabledForegroundColor: darkOnSurfaceColor.withValues(alpha: 0.38),
        elevation: 0, // No elevation for filled buttons
        padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 8),
        minimumSize: const Size(64, 48),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
      ),
    ),

    outlinedButtonTheme: OutlinedButtonThemeData(
      // Outlined button styling
      style: OutlinedButton.styleFrom(
        foregroundColor: darkPrimaryColor, // Button text color
        disabledForegroundColor: darkOnSurfaceColor.withValues(alpha: 0.38),
        side: const BorderSide(
          color: darkOutlineColor,
          width: 1,
        ), // Button border
        padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 8),
        minimumSize: const Size(64, 48),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
      ),
    ),

    textButtonTheme: TextButtonThemeData(
      // Text button styling
      style: TextButton.styleFrom(
        foregroundColor: darkPrimaryColor, // Button text color
        disabledForegroundColor: darkOnSurfaceColor.withValues(alpha: 0.38),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
        minimumSize: const Size(64, 48),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
      ),
    ),

    iconButtonTheme: IconButtonThemeData(
      // Icon button styling
      style: IconButton.styleFrom(
        foregroundColor: darkOnSurfaceVariantColor, // Icon color
        disabledForegroundColor: darkOnSurfaceColor.withValues(alpha: 0.38),
        minimumSize: const Size(48, 48), // Minimum touch target
        padding: const EdgeInsets.all(8),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      ),
    ),

    floatingActionButtonTheme: const FloatingActionButtonThemeData(
      // FAB styling
      backgroundColor: darkPrimaryContainerColor, // FAB background color
      foregroundColor: darkOnPrimaryContainerColor, // FAB icon color
      elevation: 6, // FAB elevation
      highlightElevation: 12, // FAB elevation when pressed
      shape: RoundedRectangleBorder(
        // FAB shape
        borderRadius: BorderRadius.all(Radius.circular(16)),
      ),
    ),

    // Input field styling
    inputDecorationTheme: InputDecorationTheme(
      filled: true, // Fill input fields
      fillColor: darkSurfaceVariantColor, // Input field background
      // Border styles
      border: OutlineInputBorder(
        // Default border
        borderRadius: BorderRadius.circular(16),
        borderSide: const BorderSide(color: darkOutlineVariantColor, width: 1),
      ),
      enabledBorder: OutlineInputBorder(
        // Enabled state border
        borderRadius: BorderRadius.circular(16),
        borderSide: const BorderSide(color: darkOutlineVariantColor, width: 1),
      ),
      focusedBorder: OutlineInputBorder(
        // Focused state border
        borderRadius: BorderRadius.circular(16),
        borderSide: const BorderSide(color: darkPrimaryColor, width: 2),
      ),
      errorBorder: OutlineInputBorder(
        // Error state border
        borderRadius: BorderRadius.circular(16),
        borderSide: const BorderSide(color: errorColor, width: 1),
      ),
      focusedErrorBorder: OutlineInputBorder(
        // Focused error state border
        borderRadius: BorderRadius.circular(16),
        borderSide: const BorderSide(color: errorColor, width: 2),
      ),
      disabledBorder: OutlineInputBorder(
        // Disabled state border
        borderRadius: BorderRadius.circular(16),
        borderSide: BorderSide(
          color: darkOnSurfaceColor.withValues(alpha: 0.12),
          width: 1,
        ),
      ),

      // Content styling
      contentPadding: const EdgeInsets.symmetric(
        horizontal: 16,
        vertical: 16,
      ), // Input field padding
      hintStyle: TextStyle(
        color: darkOnSurfaceVariantColor.withValues(alpha: 0.6),
      ), // Hint text style
      labelStyle: const TextStyle(
        color: darkOnSurfaceVariantColor,
      ), // Label text style
      errorStyle: const TextStyle(color: errorColor), // Error text style
      helperStyle: TextStyle(
        color: darkOnSurfaceVariantColor.withValues(alpha: 0.6),
      ), // Helper text style
      // Icon styling
      prefixIconColor: darkOnSurfaceVariantColor, // Prefix icon color
      suffixIconColor: darkOnSurfaceVariantColor, // Suffix icon color
    ),

    // Card styling
    cardTheme: CardThemeData(
      color: darkSurfaceColor, // Card background color
      surfaceTintColor: Colors.transparent, // Cards use the base surface color
      shadowColor: shadowColor, // Card shadow color
      elevation: 0, // Card elevation
      margin: const EdgeInsets.all(4), // Card margin
      shape: RoundedRectangleBorder(
        // Card shape
        borderRadius: BorderRadius.circular(24),
      ),
    ),

    // Dialog styling
    dialogTheme: DialogThemeData(
      backgroundColor: darkSurfaceColor, // Dialog background
      surfaceTintColor: surfaceTintColor, // Dialog surface tint
      elevation: 24, // Dialog elevation
      shadowColor: shadowColor, // Dialog shadow
      shape: RoundedRectangleBorder(
        // Dialog shape
        borderRadius: BorderRadius.circular(28),
      ),
      titleTextStyle: const TextStyle(
        // Dialog title style
        fontSize: 24,
        fontWeight: FontWeight.w400,
        color: darkOnSurfaceColor,
      ),
      contentTextStyle: const TextStyle(
        // Dialog content style
        fontSize: 16,
        fontWeight: FontWeight.w400,
        color: darkOnSurfaceColor,
      ),
    ),

    // Bottom sheet styling
    bottomSheetTheme: const BottomSheetThemeData(
      backgroundColor: darkSurfaceColor, // Bottom sheet background
      surfaceTintColor: surfaceTintColor, // Bottom sheet surface tint
      elevation: 1, // Bottom sheet elevation
      modalElevation: 1, // Modal bottom sheet elevation
      shape: RoundedRectangleBorder(
        // Bottom sheet shape
        borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
      ),
      showDragHandle: true, // Show drag handle
      dragHandleColor: darkOutlineVariantColor, // Drag handle color
    ),

    // Snackbar styling
    snackBarTheme: SnackBarThemeData(
      backgroundColor: darkInverseSurfaceColor, // Snackbar background
      contentTextStyle: const TextStyle(
        color: darkOnInverseSurfaceColor,
      ), // Snackbar text style
      actionTextColor: darkInversePrimaryColor, // Snackbar action color
      behavior: SnackBarBehavior.floating, // Snackbar behavior
      shape: RoundedRectangleBorder(
        // Snackbar shape
        borderRadius: BorderRadius.circular(4),
      ),
      elevation: 6, // Snackbar elevation
    ),

    // Switch styling
    switchTheme: SwitchThemeData(
      thumbColor: WidgetStateProperty.resolveWith<Color>((states) {
        if (states.contains(WidgetState.selected)) {
          return darkOnPrimaryColor; // Selected thumb color
        }
        return darkOutlineColor; // Unselected thumb color
      }),
      trackColor: WidgetStateProperty.resolveWith<Color>((states) {
        if (states.contains(WidgetState.selected)) {
          return darkPrimaryColor; // Selected track color
        }
        return darkSurfaceVariantColor; // Unselected track color
      }),
    ),

    // Checkbox styling
    checkboxTheme: CheckboxThemeData(
      fillColor: WidgetStateProperty.resolveWith<Color>((states) {
        if (states.contains(WidgetState.selected)) {
          return darkPrimaryColor; // Selected checkbox color
        }
        return Colors.transparent; // Unselected checkbox color
      }),
      checkColor: WidgetStateProperty.all(
        darkOnPrimaryColor,
      ), // Checkmark color
      side: const BorderSide(
        color: darkOutlineColor,
        width: 2,
      ), // Checkbox border
      shape: RoundedRectangleBorder(
        // Checkbox shape
        borderRadius: BorderRadius.circular(2),
      ),
    ),

    // Radio button styling
    radioTheme: RadioThemeData(
      fillColor: WidgetStateProperty.resolveWith<Color>((states) {
        if (states.contains(WidgetState.selected)) {
          return darkPrimaryColor; // Selected radio color
        }
        return darkOutlineColor; // Unselected radio color
      }),
    ),

    // Slider styling
    sliderTheme: SliderThemeData(
      activeTrackColor: darkPrimaryColor, // Active track color
      inactiveTrackColor: darkSurfaceVariantColor, // Inactive track color
      thumbColor: darkPrimaryColor, // Thumb color
      overlayColor: darkPrimaryColor.withValues(
        alpha: 0.12,
      ), // Thumb overlay color
      valueIndicatorColor: darkPrimaryColor, // Value indicator background
      valueIndicatorTextStyle: const TextStyle(
        // Value indicator text style
        color: darkOnPrimaryColor,
        fontSize: 14,
        fontWeight: FontWeight.w500,
      ),
    ),

    // Progress indicator styling
    progressIndicatorTheme: const ProgressIndicatorThemeData(
      color: darkPrimaryColor, // Progress indicator color
      linearTrackColor: darkSurfaceVariantColor, // Linear progress track color
      circularTrackColor:
          darkSurfaceVariantColor, // Circular progress track color
    ),

    // List tile styling
    listTileTheme: const ListTileThemeData(
      tileColor: Colors.transparent, // List tile background
      selectedTileColor: darkPrimaryContainerColor, // Selected tile background
      iconColor: darkOnSurfaceVariantColor, // List tile icon color
      textColor: darkOnSurfaceColor, // List tile text color
      titleTextStyle: TextStyle(
        // List tile title style
        fontSize: 16,
        fontWeight: FontWeight.w400,
        color: darkOnSurfaceColor,
      ),
      subtitleTextStyle: TextStyle(
        // List tile subtitle style
        fontSize: 14,
        fontWeight: FontWeight.w400,
        color: darkOnSurfaceVariantColor,
      ),
      leadingAndTrailingTextStyle: TextStyle(
        // Leading/trailing text style
        fontSize: 14,
        fontWeight: FontWeight.w400,
        color: darkOnSurfaceVariantColor,
      ),
      contentPadding: EdgeInsets.symmetric(horizontal: 16), // List tile padding
      minVerticalPadding: 8, // Minimum vertical padding
      shape: RoundedRectangleBorder(
        // List tile shape
        borderRadius: BorderRadius.all(Radius.circular(8)),
      ),
    ),

    // Divider styling
    dividerTheme: DividerThemeData(
      color: darkOutlineVariantColor, // Divider color
      thickness: 1, // Divider thickness
      space: 16, // Divider space
    ),
  );

  // ==========================================================================
  // LIGHT THEME - Complete light theme configuration
  // ==========================================================================

  static final ThemeData lightTheme = ThemeData(
    // Core theme properties
    useMaterial3: true, // Enable Material 3 design system
    brightness: Brightness.light, // Light theme brightness
    // Color scheme - All colors for light theme
    colorScheme: const ColorScheme.light(
      // Primary colors
      primary: primaryColor, // Main primary color
      onPrimary: onPrimaryColor, // Text/icons on primary
      primaryContainer: primaryContainerColor, // Primary container background
      onPrimaryContainer:
          onPrimaryContainerColor, // Text/icons on primary container
      // Secondary colors
      secondary: secondaryColor, // Secondary accent color
      onSecondary: onSecondaryColor, // Text/icons on secondary
      secondaryContainer:
          secondaryContainerColor, // Secondary container background
      onSecondaryContainer:
          onSecondaryContainerColor, // Text/icons on secondary container
      // Tertiary colors
      tertiary: tertiaryColor, // Tertiary accent color
      onTertiary: onTertiaryColor, // Text/icons on tertiary
      tertiaryContainer:
          tertiaryContainerColor, // Tertiary container background
      onTertiaryContainer:
          onTertiaryContainerColor, // Text/icons on tertiary container
      // Error colors
      error: errorColor, // Error color for warnings/errors
      onError: onErrorColor, // Text/icons on error color
      errorContainer: errorContainerColor, // Error container background
      onErrorContainer: onErrorContainerColor, // Text/icons on error container
      // Surface colors
      surface: lightSurfaceColor, // Main surface background
      onSurface: lightOnSurfaceColor, // Text/icons on surface
      surfaceContainerHighest:
          lightSurfaceVariantColor, // Alternative surface color (replaces surfaceVariant)
      onSurfaceVariant:
          lightOnSurfaceVariantColor, // Text/icons on surface variant
      // Outline colors
      outline: lightOutlineColor, // Border and divider color
      outlineVariant: lightOutlineVariantColor, // Alternative outline color
      // Inverse colors
      inverseSurface:
          lightInverseSurfaceColor, // Inverse surface (like snackbar)
      onInverseSurface: lightOnInverseSurfaceColor, // Text on inverse surface
      inversePrimary:
          lightInversePrimaryColor, // Primary color on inverse surface
      // Shadow and surface tint
      shadow: shadowColor, // Shadow color for elevation
      surfaceTint: surfaceTintColor, // Tint for elevated surfaces
    ),

    // Main app background color
    scaffoldBackgroundColor:
        lightBackgroundColor, // Background color for Scaffold
    // App bar styling
    appBarTheme: const AppBarTheme(
      backgroundColor: lightBackgroundColor, // App bar background color
      foregroundColor: lightOnSurfaceColor, // App bar text/icon color
      elevation: 0, // App bar elevation (shadow)
      surfaceTintColor: surfaceTintColor, // App bar surface tint
      shadowColor: shadowColor, // App bar shadow color
      scrolledUnderElevation: 0, // Preserve the matte bar when scrolled under
      titleTextStyle: TextStyle(
        // App bar title text style
        fontSize: 21,
        fontWeight: FontWeight.w700,
        color: lightOnSurfaceColor,
      ),
    ),

    // Text theme
    textTheme: lightTextTheme, // Apply light text theme
    primaryTextTheme: lightTextTheme, // Primary text theme
    // Button themes
    elevatedButtonTheme: ElevatedButtonThemeData(
      // Elevated button styling
      style: ElevatedButton.styleFrom(
        backgroundColor: primaryColor, // Button background color
        foregroundColor: onPrimaryColor, // Button text/icon color
        disabledBackgroundColor: lightOnSurfaceColor.withValues(
          alpha: 0.12,
        ), // Disabled background
        disabledForegroundColor: lightOnSurfaceColor.withValues(
          alpha: 0.38,
        ), // Disabled text color
        elevation: 0, // Button elevation
        shadowColor: shadowColor, // Button shadow color
        surfaceTintColor: surfaceTintColor, // Button surface tint
        padding: const EdgeInsets.symmetric(
          horizontal: 24,
          vertical: 8,
        ), // Button padding
        minimumSize: const Size(64, 48), // Minimum button size
        maximumSize: Size.infinite, // Maximum button size
        shape: RoundedRectangleBorder(
          // Button shape
          borderRadius: BorderRadius.circular(20), // Button border radius
        ),
        textStyle: const TextStyle(
          // Button text style
          fontSize: 14,
          fontWeight: FontWeight.w500,
          letterSpacing: 0.1,
        ),
      ),
    ),

    filledButtonTheme: FilledButtonThemeData(
      // Filled button styling
      style: FilledButton.styleFrom(
        backgroundColor: primaryColor, // Button background
        foregroundColor: onPrimaryColor, // Button text color
        disabledBackgroundColor: lightOnSurfaceColor.withValues(alpha: 0.12),
        disabledForegroundColor: lightOnSurfaceColor.withValues(alpha: 0.38),
        elevation: 0, // No elevation for filled buttons
        padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 8),
        minimumSize: const Size(64, 48),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
      ),
    ),

    outlinedButtonTheme: OutlinedButtonThemeData(
      // Outlined button styling
      style: OutlinedButton.styleFrom(
        foregroundColor: primaryColor, // Button text color
        disabledForegroundColor: lightOnSurfaceColor.withValues(alpha: 0.38),
        side: const BorderSide(
          color: lightOutlineColor,
          width: 1,
        ), // Button border
        padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 8),
        minimumSize: const Size(64, 48),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
      ),
    ),

    textButtonTheme: TextButtonThemeData(
      // Text button styling
      style: TextButton.styleFrom(
        foregroundColor: primaryColor, // Button text color
        disabledForegroundColor: lightOnSurfaceColor.withValues(alpha: 0.38),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
        minimumSize: const Size(64, 48),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
      ),
    ),

    iconButtonTheme: IconButtonThemeData(
      // Icon button styling
      style: IconButton.styleFrom(
        foregroundColor: lightOnSurfaceVariantColor, // Icon color
        disabledForegroundColor: lightOnSurfaceColor.withValues(alpha: 0.38),
        minimumSize: const Size(48, 48), // Minimum touch target
        padding: const EdgeInsets.all(8),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      ),
    ),

    floatingActionButtonTheme: const FloatingActionButtonThemeData(
      // FAB styling
      backgroundColor: primaryContainerColor, // FAB background color
      foregroundColor: onPrimaryContainerColor, // FAB icon color
      elevation: 6, // FAB elevation
      highlightElevation: 12, // FAB elevation when pressed
      shape: RoundedRectangleBorder(
        // FAB shape
        borderRadius: BorderRadius.all(Radius.circular(16)),
      ),
    ),

    // Input field styling
    inputDecorationTheme: InputDecorationTheme(
      filled: true, // Fill input fields
      fillColor: lightSurfaceVariantColor, // Input field background
      // Border styles
      border: OutlineInputBorder(
        // Default border
        borderRadius: BorderRadius.circular(16),
        borderSide: const BorderSide(color: lightOutlineVariantColor, width: 1),
      ),
      enabledBorder: OutlineInputBorder(
        // Enabled state border
        borderRadius: BorderRadius.circular(16),
        borderSide: const BorderSide(color: lightOutlineVariantColor, width: 1),
      ),
      focusedBorder: OutlineInputBorder(
        // Focused state border
        borderRadius: BorderRadius.circular(16),
        borderSide: const BorderSide(color: primaryColor, width: 2),
      ),
      errorBorder: OutlineInputBorder(
        // Error state border
        borderRadius: BorderRadius.circular(16),
        borderSide: const BorderSide(color: errorColor, width: 1),
      ),
      focusedErrorBorder: OutlineInputBorder(
        // Focused error state border
        borderRadius: BorderRadius.circular(16),
        borderSide: const BorderSide(color: errorColor, width: 2),
      ),
      disabledBorder: OutlineInputBorder(
        // Disabled state border
        borderRadius: BorderRadius.circular(16),
        borderSide: BorderSide(
          color: lightOnSurfaceColor.withValues(alpha: 0.12),
          width: 1,
        ),
      ),

      // Content styling
      contentPadding: const EdgeInsets.symmetric(
        horizontal: 16,
        vertical: 16,
      ), // Input field padding
      hintStyle: TextStyle(
        color: lightOnSurfaceVariantColor.withValues(alpha: 0.6),
      ), // Hint text style
      labelStyle: const TextStyle(
        color: lightOnSurfaceVariantColor,
      ), // Label text style
      errorStyle: const TextStyle(color: errorColor), // Error text style
      helperStyle: TextStyle(
        color: lightOnSurfaceVariantColor.withValues(alpha: 0.6),
      ), // Helper text style
      // Icon styling
      prefixIconColor: lightOnSurfaceVariantColor, // Prefix icon color
      suffixIconColor: lightOnSurfaceVariantColor, // Suffix icon color
    ),

    // Card styling
    cardTheme: CardThemeData(
      color: lightSurfaceColor, // Card background color
      surfaceTintColor: Colors.transparent, // Cards use the base surface color
      shadowColor: shadowColor, // Card shadow color
      elevation: 0, // Card elevation
      margin: const EdgeInsets.all(4), // Card margin
      shape: RoundedRectangleBorder(
        // Card shape
        borderRadius: BorderRadius.circular(24),
      ),
    ),

    // Dialog styling
    dialogTheme: DialogThemeData(
      backgroundColor: lightSurfaceColor, // Dialog background
      surfaceTintColor: surfaceTintColor, // Dialog surface tint
      elevation: 24, // Dialog elevation
      shadowColor: shadowColor, // Dialog shadow
      shape: RoundedRectangleBorder(
        // Dialog shape
        borderRadius: BorderRadius.circular(28),
      ),
      titleTextStyle: const TextStyle(
        // Dialog title style
        fontSize: 24,
        fontWeight: FontWeight.w400,
        color: lightOnSurfaceColor,
      ),
      contentTextStyle: const TextStyle(
        // Dialog content style
        fontSize: 16,
        fontWeight: FontWeight.w400,
        color: lightOnSurfaceColor,
      ),
    ),

    // Bottom sheet styling
    bottomSheetTheme: const BottomSheetThemeData(
      backgroundColor: lightSurfaceColor, // Bottom sheet background
      surfaceTintColor: surfaceTintColor, // Bottom sheet surface tint
      elevation: 1, // Bottom sheet elevation
      modalElevation: 1, // Modal bottom sheet elevation
      shape: RoundedRectangleBorder(
        // Bottom sheet shape
        borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
      ),
      showDragHandle: true, // Show drag handle
      dragHandleColor: lightOutlineVariantColor, // Drag handle color
    ),

    // Snackbar styling
    snackBarTheme: SnackBarThemeData(
      backgroundColor: lightInverseSurfaceColor, // Snackbar background
      contentTextStyle: const TextStyle(
        color: lightOnInverseSurfaceColor,
      ), // Snackbar text style
      actionTextColor: lightInversePrimaryColor, // Snackbar action color
      behavior: SnackBarBehavior.floating, // Snackbar behavior
      shape: RoundedRectangleBorder(
        // Snackbar shape
        borderRadius: BorderRadius.circular(4),
      ),
      elevation: 6, // Snackbar elevation
    ),

    // Switch styling
    switchTheme: SwitchThemeData(
      thumbColor: WidgetStateProperty.resolveWith<Color>((states) {
        if (states.contains(WidgetState.selected)) {
          return onPrimaryColor; // Selected thumb color
        }
        return lightOutlineColor; // Unselected thumb color
      }),
      trackColor: WidgetStateProperty.resolveWith<Color>((states) {
        if (states.contains(WidgetState.selected)) {
          return primaryColor; // Selected track color
        }
        return lightSurfaceVariantColor; // Unselected track color
      }),
    ),

    // Checkbox styling
    checkboxTheme: CheckboxThemeData(
      fillColor: WidgetStateProperty.resolveWith<Color>((states) {
        if (states.contains(WidgetState.selected)) {
          return primaryColor; // Selected checkbox color
        }
        return Colors.transparent; // Unselected checkbox color
      }),
      checkColor: WidgetStateProperty.all(onPrimaryColor), // Checkmark color
      side: const BorderSide(
        color: lightOutlineColor,
        width: 2,
      ), // Checkbox border
      shape: RoundedRectangleBorder(
        // Checkbox shape
        borderRadius: BorderRadius.circular(2),
      ),
    ),

    // Radio button styling
    radioTheme: RadioThemeData(
      fillColor: WidgetStateProperty.resolveWith<Color>((states) {
        if (states.contains(WidgetState.selected)) {
          return primaryColor; // Selected radio color
        }
        return lightOutlineColor; // Unselected radio color
      }),
    ),

    // Slider styling
    sliderTheme: SliderThemeData(
      activeTrackColor: primaryColor, // Active track color
      inactiveTrackColor: lightSurfaceVariantColor, // Inactive track color
      thumbColor: primaryColor, // Thumb color
      overlayColor: primaryColor.withValues(alpha: 0.12), // Thumb overlay color
      valueIndicatorColor: primaryColor, // Value indicator background
      valueIndicatorTextStyle: const TextStyle(
        // Value indicator text style
        color: onPrimaryColor,
        fontSize: 14,
        fontWeight: FontWeight.w500,
      ),
    ),

    // Progress indicator styling
    progressIndicatorTheme: const ProgressIndicatorThemeData(
      color: primaryColor, // Progress indicator color
      linearTrackColor: lightSurfaceVariantColor, // Linear progress track color
      circularTrackColor:
          lightSurfaceVariantColor, // Circular progress track color
    ),

    // List tile styling
    listTileTheme: const ListTileThemeData(
      tileColor: Colors.transparent, // List tile background
      selectedTileColor: primaryContainerColor, // Selected tile background
      iconColor: lightOnSurfaceVariantColor, // List tile icon color
      textColor: lightOnSurfaceColor, // List tile text color
      titleTextStyle: TextStyle(
        // List tile title style
        fontSize: 16,
        fontWeight: FontWeight.w400,
        color: lightOnSurfaceColor,
      ),
      subtitleTextStyle: TextStyle(
        // List tile subtitle style
        fontSize: 14,
        fontWeight: FontWeight.w400,
        color: lightOnSurfaceVariantColor,
      ),
      leadingAndTrailingTextStyle: TextStyle(
        // Leading/trailing text style
        fontSize: 14,
        fontWeight: FontWeight.w400,
        color: lightOnSurfaceVariantColor,
      ),
      contentPadding: EdgeInsets.symmetric(horizontal: 16), // List tile padding
      minVerticalPadding: 8, // Minimum vertical padding
      shape: RoundedRectangleBorder(
        // List tile shape
        borderRadius: BorderRadius.all(Radius.circular(8)),
      ),
    ),

    // Divider styling
    dividerTheme: DividerThemeData(
      color: lightOutlineVariantColor, // Divider color
      thickness: 1, // Divider thickness
      space: 16, // Divider space
    ),
  );
}
