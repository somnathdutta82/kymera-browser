# Update Notification System Demo

The Kymera Browser now includes a visual update notification system that appears only when updates are available.

## Features

### Visual States
1. **Update Available**: Blue notification with "Update" text and up arrow
2. **Update Downloaded**: Green notification with "Restart" text and pulsing animation
3. **Hidden**: No notification when no updates are available

### User Experience
- **Non-intrusive**: Only appears when needed
- **Animated**: Smooth slide-in animation from top
- **Interactive**: Click to open Settings (for available) or restart (for downloaded)
- **Dismissible**: Users can click × to hide the notification
- **Contextual**: Different states provide clear next steps

## Testing the Notification (Development)

Since auto-updates only work in packaged apps, we've included developer helpers for testing:

### Open Developer Console
1. Launch the browser with `npm start`
2. Open DevTools (F12 or Ctrl+Shift+I)
3. Go to Console tab

### Test Commands
```javascript
// Show "Update Available" notification
__kymeraUpdateDemo.showAvailable()

// Show "Update Downloaded" notification (with restart option)
__kymeraUpdateDemo.showDownloaded()

// Hide notification
__kymeraUpdateDemo.hide()
```

## UI/UX Design Details

### Material You Design Integration
- Uses Material Design 3 color tokens
- Follows elevation and shadow guidelines
- Implements motion specifications (duration and easing)

### Visual Hierarchy
- **Primary action**: Blue for "Update Available", Green for "Downloaded"
- **Secondary action**: Subtle dismiss button
- **Animation**: 300ms slide-in with ease-out timing
- **States**: Hover effects with elevation changes

### Accessibility
- Semantic button elements with descriptive titles
- High contrast colors meeting WCAG guidelines
- Keyboard navigable interface
- Clear visual feedback for all states

### Responsive Behavior
- Adapts to light/dark themes automatically
- Maintains proper spacing in toolbar
- Handles window resizing gracefully

## Production Behavior

In a packaged app with proper update server configuration:

1. **Automatic Checks**: Background checks every 4 hours
2. **Update Available**: Notification appears, clicking opens Settings
3. **Silent Download**: Progress handled in background
4. **Ready to Install**: Green notification with restart option
5. **Auto-install**: Occurs on app quit or manual restart

## Integration Points

### Main Process
- `src/main/updates.ts`: Auto-updater logic and IPC handlers
- Events: checking, available, not-available, progress, downloaded, error

### Renderer Process
- `src/renderer/ui/App.tsx`: Notification state and UI logic
- `src/renderer/styles.css`: Material Design styling and animations

### Settings Integration
- Updates section in Settings page
- Manual "Check for updates" button
- Version display and progress indicators

## Best Practices Implemented

1. **Progressive Enhancement**: Works without updates API
2. **Graceful Degradation**: Fails silently if updater unavailable
3. **Performance**: Minimal impact on app startup
4. **User Control**: Dismissible and non-blocking
5. **Visual Consistency**: Matches app design language
