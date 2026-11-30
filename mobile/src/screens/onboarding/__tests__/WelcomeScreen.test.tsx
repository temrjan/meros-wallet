/**
 * WelcomeScreen — render smoke. Verifies the production layout (brand
 * wordmark + dual CTA + DEV panel) does not throw under the Jest
 * environment.
 *
 * Aligned с Phase 3 testing pattern (Button / ThemeSwitcher / etc): no
 * interaction simulation. NativeWind's css-interop wrapper resolves к
 * `null` в Jest, making `.toMatchSnapshot()` and Press-event-based tests
 * fake assertions. CTA wiring + tap behaviour are verified manually via
 * `_ComponentsScreen` and physical-device smoke testing.
 *
 * `useNavigation` is mocked at file scope — без а `NavigationContainer`
 * parent the hook throws on cold mount. Returning а static
 * `{ navigate: () => undefined }` mirrors the prod shape для render-time
 * type checks.
 */

const mockNavigate = jest.fn();

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual<object>('@react-navigation/native'),
  useNavigation: () => ({ navigate: mockNavigate }),
}));

import React from 'react';
import renderer, { act } from 'react-test-renderer';
import WelcomeScreen from '../WelcomeScreen';

describe('WelcomeScreen', () => {
  beforeEach(() => {
    mockNavigate.mockClear();
  });

  it('renders without throwing', () => {
    expect(() => renderer.create(<WelcomeScreen />)).not.toThrow();
  });

  it('creating a new wallet goes straight to PIN setup, not to the phrase screens', () => {
    let tr!: renderer.ReactTestRenderer;
    act(() => {
      tr = renderer.create(<WelcomeScreen />);
    });
    const create = tr.root.findAll(
      (n) =>
        n.props?.accessibilityLabel === 'Create a new wallet' &&
        typeof n.props?.onPress === 'function',
    )[0];
    if (create === undefined) throw new Error('no create button');
    act(() => {
      create.props.onPress();
    });
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith('CreatePin');
  });
});
