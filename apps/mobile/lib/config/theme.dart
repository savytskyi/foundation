// lib/config/theme.dart
import 'package:flutter/material.dart';

class AppTheme {
  // ==========================================================================
  // COLORS - Base color palette
  // ==========================================================================

  // Primary colors - Main brand colors used throughout the app
  static const Color primaryColor = Color(
    0xFF6750A4,
  ); // Main primary color (Material 3 default)
  static const Color onPrimaryColor = Color(
    0xFFFFFFFF,
  ); // Text/icons on primary color
  static const Color primaryContainerColor = Color(
    0xFFEADFFF,
  ); // Container using primary color
  static const Color onPrimaryContainerColor = Color(
    0xFF21005D,
  ); // Text/icons on primary container

  // Secondary colors - Supporting colors for accents and highlights
  static const Color secondaryColor = Color(
    0xFF625B71,
  ); // Secondary brand color
  static const Color onSecondaryColor = Color(
    0xFFFFFFFF,
  ); // Text/icons on secondary color
  static const Color secondaryContainerColor = Color(
    0xFFE8DEF8,
  ); // Container using secondary color
  static const Color onSecondaryContainerColor = Color(
    0xFF1D192B,
  ); // Text/icons on secondary container

  // Tertiary colors - Additional accent colors for variety
  static const Color tertiaryColor = Color(0xFF7D5260); // Tertiary accent color
  static const Color onTertiaryColor = Color(
    0xFFFFFFFF,
  ); // Text/icons on tertiary color
  static const Color tertiaryContainerColor = Color(
    0xFFFFD8E4,
  ); // Container using tertiary color
  static const Color onTertiaryContainerColor = Color(
    0xFF31111D,
  ); // Text/icons on tertiary container

  // Error colors - Used for error states, warnings, and destructive actions
  static const Color errorColor = Color(0xFFBA1A1A); // Main error color
  static const Color onErrorColor = Color(
    0xFFFFFFFF,
  ); // Text/icons on error color
  static const Color errorContainerColor = Color(
    0xFFFFDAD6,
  ); // Error container background
  static const Color onErrorContainerColor = Color(
    0xFF410002,
  ); // Text/icons on error container

  // Surface colors - Background colors for different UI surfaces
  static const Color lightSurfaceColor = Color(
    0xFFFEF7FF,
  ); // Light theme surface background
  static const Color darkSurfaceColor = Color(
    0xFF141218,
  ); // Dark theme surface background
  static const Color lightOnSurfaceColor = Color(
    0xFF1D1B20,
  ); // Text/icons on light surface
  static const Color darkOnSurfaceColor = Color(
    0xFFE6E0E9,
  ); // Text/icons on dark surface

  // Surface variant colors - Alternative surface colors for cards, dialogs
  static const Color lightSurfaceVariantColor = Color(
    0xFFE7E0EC,
  ); // Light theme surface variant
  static const Color darkSurfaceVariantColor = Color(
    0xFF49454F,
  ); // Dark theme surface variant
  static const Color lightOnSurfaceVariantColor = Color(
    0xFF49454F,
  ); // Text/icons on light surface variant
  static const Color darkOnSurfaceVariantColor = Color(
    0xFFCAC4D0,
  ); // Text/icons on dark surface variant

  // Outline colors - Used for borders, dividers, and separators
  static const Color lightOutlineColor = Color(
    0xFF79747E,
  ); // Light theme outline color
  static const Color darkOutlineColor = Color(
    0xFF938F99,
  ); // Dark theme outline color
  static const Color lightOutlineVariantColor = Color(
    0xFFCAC4D0,
  ); // Light theme outline variant
  static const Color darkOutlineVariantColor = Color(
    0xFF49454F,
  ); // Dark theme outline variant

  // Background colors - Main app background colors
  static const Color lightBackgroundColor = Color(
    0xFFFEF7FF,
  ); // Light theme background
  static const Color darkBackgroundColor = Color(
    0xFF141218,
  ); // Dark theme background
  static const Color lightOnBackgroundColor = Color(
    0xFF1D1B20,
  ); // Text/icons on light background
  static const Color darkOnBackgroundColor = Color(
    0xFFE6E0E9,
  ); // Text/icons on dark background

  // Inverse colors - Used for high contrast elements like snackbars
  static const Color lightInverseSurfaceColor = Color(
    0xFF322F35,
  ); // Light theme inverse surface
  static const Color darkInverseSurfaceColor = Color(
    0xFFE6E0E9,
  ); // Dark theme inverse surface
  static const Color lightOnInverseSurfaceColor = Color(
    0xFFF5EFF7,
  ); // Text on light inverse surface
  static const Color darkOnInverseSurfaceColor = Color(
    0xFF1D1B20,
  ); // Text on dark inverse surface
  static const Color lightInversePrimaryColor = Color(
    0xFFD0BCFF,
  ); // Primary color on inverse surface
  static const Color darkInversePrimaryColor = Color(
    0xFF6750A4,
  ); // Primary color on inverse surface

  // Shadow and overlay colors
  static const Color shadowColor = Color(
    0xFF000000,
  ); // Shadow color for elevation
  static const Color surfaceTintColor = Color(
    0xFF6750A4,
  ); // Tint color for elevated surfaces

  // ==========================================================================
  // TEXT THEMES - Typography scale with all text styles
  // ==========================================================================

  static const TextTheme lightTextTheme = TextTheme(
    // Display styles - Largest text, used for hero content
    displayLarge: TextStyle(
      // Largest display text (57sp)
      fontSize: 57,
      fontWeight: FontWeight.w400,
      letterSpacing: -0.25,
      height: 1.12,
      color: lightOnSurfaceColor,
    ),
    displayMedium: TextStyle(
      // Medium display text (45sp)
      fontSize: 45,
      fontWeight: FontWeight.w400,
      letterSpacing: 0,
      height: 1.16,
      color: lightOnSurfaceColor,
    ),
    displaySmall: TextStyle(
      // Small display text (36sp)
      fontSize: 36,
      fontWeight: FontWeight.w400,
      letterSpacing: 0,
      height: 1.22,
      color: lightOnSurfaceColor,
    ),

    // Headline styles - High-emphasis text, shorter than display
    headlineLarge: TextStyle(
      // Large headline (32sp)
      fontSize: 32,
      fontWeight: FontWeight.w400,
      letterSpacing: 0,
      height: 1.25,
      color: lightOnSurfaceColor,
    ),
    headlineMedium: TextStyle(
      // Medium headline (28sp)
      fontSize: 28,
      fontWeight: FontWeight.w400,
      letterSpacing: 0,
      height: 1.29,
      color: lightOnSurfaceColor,
    ),
    headlineSmall: TextStyle(
      // Small headline (24sp)
      fontSize: 24,
      fontWeight: FontWeight.w400,
      letterSpacing: 0,
      height: 1.33,
      color: lightOnSurfaceColor,
    ),

    // Title styles - Medium-emphasis text, shorter than headline
    titleLarge: TextStyle(
      // Large title (22sp)
      fontSize: 22,
      fontWeight: FontWeight.w400,
      letterSpacing: 0,
      height: 1.27,
      color: lightOnSurfaceColor,
    ),
    titleMedium: TextStyle(
      // Medium title (16sp) - Used for card titles
      fontSize: 16,
      fontWeight: FontWeight.w500,
      letterSpacing: 0.15,
      height: 1.50,
      color: lightOnSurfaceColor,
    ),
    titleSmall: TextStyle(
      // Small title (14sp) - Used for list item titles
      fontSize: 14,
      fontWeight: FontWeight.w500,
      letterSpacing: 0.1,
      height: 1.43,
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
      // Largest display text (57sp)
      fontSize: 57,
      fontWeight: FontWeight.w400,
      letterSpacing: -0.25,
      height: 1.12,
      color: darkOnSurfaceColor,
    ),
    displayMedium: TextStyle(
      // Medium display text (45sp)
      fontSize: 45,
      fontWeight: FontWeight.w400,
      letterSpacing: 0,
      height: 1.16,
      color: darkOnSurfaceColor,
    ),
    displaySmall: TextStyle(
      // Small display text (36sp)
      fontSize: 36,
      fontWeight: FontWeight.w400,
      letterSpacing: 0,
      height: 1.22,
      color: darkOnSurfaceColor,
    ),

    // Headline styles - High-emphasis text, shorter than display
    headlineLarge: TextStyle(
      // Large headline (32sp)
      fontSize: 32,
      fontWeight: FontWeight.w400,
      letterSpacing: 0,
      height: 1.25,
      color: darkOnSurfaceColor,
    ),
    headlineMedium: TextStyle(
      // Medium headline (28sp)
      fontSize: 28,
      fontWeight: FontWeight.w400,
      letterSpacing: 0,
      height: 1.29,
      color: darkOnSurfaceColor,
    ),
    headlineSmall: TextStyle(
      // Small headline (24sp)
      fontSize: 24,
      fontWeight: FontWeight.w400,
      letterSpacing: 0,
      height: 1.33,
      color: darkOnSurfaceColor,
    ),

    // Title styles - Medium-emphasis text, shorter than headline
    titleLarge: TextStyle(
      // Large title (22sp)
      fontSize: 22,
      fontWeight: FontWeight.w400,
      letterSpacing: 0,
      height: 1.27,
      color: darkOnSurfaceColor,
    ),
    titleMedium: TextStyle(
      // Medium title (16sp) - Used for card titles
      fontSize: 16,
      fontWeight: FontWeight.w500,
      letterSpacing: 0.15,
      height: 1.50,
      color: darkOnSurfaceColor,
    ),
    titleSmall: TextStyle(
      // Small title (14sp) - Used for list item titles
      fontSize: 14,
      fontWeight: FontWeight.w500,
      letterSpacing: 0.1,
      height: 1.43,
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
      backgroundColor: darkSurfaceColor, // App bar background color
      foregroundColor: darkOnSurfaceColor, // App bar text/icon color
      elevation: 0, // App bar elevation (shadow)
      surfaceTintColor: surfaceTintColor, // App bar surface tint
      shadowColor: shadowColor, // App bar shadow color
      scrolledUnderElevation: 3, // Elevation when scrolled under
      titleTextStyle: TextStyle(
        // App bar title text style
        fontSize: 22,
        fontWeight: FontWeight.w400,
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
        backgroundColor: primaryColor, // Button background color
        foregroundColor: onPrimaryColor, // Button text/icon color
        disabledBackgroundColor: darkOnSurfaceColor.withValues(
          alpha: 0.12,
        ), // Disabled background
        disabledForegroundColor: darkOnSurfaceColor.withValues(
          alpha: 0.38,
        ), // Disabled text color
        elevation: 1, // Button elevation
        shadowColor: shadowColor, // Button shadow color
        surfaceTintColor: surfaceTintColor, // Button surface tint
        padding: const EdgeInsets.symmetric(
          horizontal: 24,
          vertical: 8,
        ), // Button padding
        minimumSize: const Size(64, 40), // Minimum button size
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
        disabledBackgroundColor: darkOnSurfaceColor.withValues(alpha: 0.12),
        disabledForegroundColor: darkOnSurfaceColor.withValues(alpha: 0.38),
        elevation: 0, // No elevation for filled buttons
        padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 8),
        minimumSize: const Size(64, 40),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
      ),
    ),

    outlinedButtonTheme: OutlinedButtonThemeData(
      // Outlined button styling
      style: OutlinedButton.styleFrom(
        foregroundColor: primaryColor, // Button text color
        disabledForegroundColor: darkOnSurfaceColor.withValues(alpha: 0.38),
        side: const BorderSide(
          color: darkOutlineColor,
          width: 1,
        ), // Button border
        padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 8),
        minimumSize: const Size(64, 40),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
      ),
    ),

    textButtonTheme: TextButtonThemeData(
      // Text button styling
      style: TextButton.styleFrom(
        foregroundColor: primaryColor, // Button text color
        disabledForegroundColor: darkOnSurfaceColor.withValues(alpha: 0.38),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
        minimumSize: const Size(64, 40),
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
      fillColor: darkSurfaceVariantColor, // Input field background
      // Border styles
      border: OutlineInputBorder(
        // Default border
        borderRadius: BorderRadius.circular(12),
        borderSide: const BorderSide(color: darkOutlineColor, width: 1),
      ),
      enabledBorder: OutlineInputBorder(
        // Enabled state border
        borderRadius: BorderRadius.circular(12),
        borderSide: const BorderSide(color: darkOutlineColor, width: 1),
      ),
      focusedBorder: OutlineInputBorder(
        // Focused state border
        borderRadius: BorderRadius.circular(12),
        borderSide: const BorderSide(color: primaryColor, width: 2),
      ),
      errorBorder: OutlineInputBorder(
        // Error state border
        borderRadius: BorderRadius.circular(12),
        borderSide: const BorderSide(color: errorColor, width: 1),
      ),
      focusedErrorBorder: OutlineInputBorder(
        // Focused error state border
        borderRadius: BorderRadius.circular(12),
        borderSide: const BorderSide(color: errorColor, width: 2),
      ),
      disabledBorder: OutlineInputBorder(
        // Disabled state border
        borderRadius: BorderRadius.circular(12),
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
      surfaceTintColor: surfaceTintColor, // Card surface tint
      shadowColor: shadowColor, // Card shadow color
      elevation: 1, // Card elevation
      margin: const EdgeInsets.all(4), // Card margin
      shape: RoundedRectangleBorder(
        // Card shape
        borderRadius: BorderRadius.circular(12),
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
          return onPrimaryColor; // Selected thumb color
        }
        return darkOutlineColor; // Unselected thumb color
      }),
      trackColor: WidgetStateProperty.resolveWith<Color>((states) {
        if (states.contains(WidgetState.selected)) {
          return primaryColor; // Selected track color
        }
        return darkSurfaceVariantColor; // Unselected track color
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
          return primaryColor; // Selected radio color
        }
        return darkOutlineColor; // Unselected radio color
      }),
    ),

    // Slider styling
    sliderTheme: SliderThemeData(
      activeTrackColor: primaryColor, // Active track color
      inactiveTrackColor: darkSurfaceVariantColor, // Inactive track color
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
      linearTrackColor: darkSurfaceVariantColor, // Linear progress track color
      circularTrackColor:
          darkSurfaceVariantColor, // Circular progress track color
    ),

    // List tile styling
    listTileTheme: const ListTileThemeData(
      tileColor: Colors.transparent, // List tile background
      selectedTileColor: primaryContainerColor, // Selected tile background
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
      backgroundColor: lightSurfaceColor, // App bar background color
      foregroundColor: lightOnSurfaceColor, // App bar text/icon color
      elevation: 0, // App bar elevation (shadow)
      surfaceTintColor: surfaceTintColor, // App bar surface tint
      shadowColor: shadowColor, // App bar shadow color
      scrolledUnderElevation: 3, // Elevation when scrolled under
      titleTextStyle: TextStyle(
        // App bar title text style
        fontSize: 22,
        fontWeight: FontWeight.w400,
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
        elevation: 1, // Button elevation
        shadowColor: shadowColor, // Button shadow color
        surfaceTintColor: surfaceTintColor, // Button surface tint
        padding: const EdgeInsets.symmetric(
          horizontal: 24,
          vertical: 8,
        ), // Button padding
        minimumSize: const Size(64, 40), // Minimum button size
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
        minimumSize: const Size(64, 40),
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
        minimumSize: const Size(64, 40),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
      ),
    ),

    textButtonTheme: TextButtonThemeData(
      // Text button styling
      style: TextButton.styleFrom(
        foregroundColor: primaryColor, // Button text color
        disabledForegroundColor: lightOnSurfaceColor.withValues(alpha: 0.38),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
        minimumSize: const Size(64, 40),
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
        borderRadius: BorderRadius.circular(12),
        borderSide: const BorderSide(color: lightOutlineColor, width: 1),
      ),
      enabledBorder: OutlineInputBorder(
        // Enabled state border
        borderRadius: BorderRadius.circular(12),
        borderSide: const BorderSide(color: lightOutlineColor, width: 1),
      ),
      focusedBorder: OutlineInputBorder(
        // Focused state border
        borderRadius: BorderRadius.circular(12),
        borderSide: const BorderSide(color: primaryColor, width: 2),
      ),
      errorBorder: OutlineInputBorder(
        // Error state border
        borderRadius: BorderRadius.circular(12),
        borderSide: const BorderSide(color: errorColor, width: 1),
      ),
      focusedErrorBorder: OutlineInputBorder(
        // Focused error state border
        borderRadius: BorderRadius.circular(12),
        borderSide: const BorderSide(color: errorColor, width: 2),
      ),
      disabledBorder: OutlineInputBorder(
        // Disabled state border
        borderRadius: BorderRadius.circular(12),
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
      surfaceTintColor: surfaceTintColor, // Card surface tint
      shadowColor: shadowColor, // Card shadow color
      elevation: 1, // Card elevation
      margin: const EdgeInsets.all(4), // Card margin
      shape: RoundedRectangleBorder(
        // Card shape
        borderRadius: BorderRadius.circular(12),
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
