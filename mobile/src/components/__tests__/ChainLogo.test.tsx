import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { AssetAvatar } from '../AssetAvatar';
import { ChainLogo } from '../ChainLogo';

describe('ChainLogo & AssetAvatar', () => {
  it('renders mainnet ChainLogo without dashed testnet ring', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <ChainLogo chainId={8453n} testnet={false} name="Base" size={32} />,
      );
    });
    const dashed = tree.root.findAll(
      (n) => n.props?.strokeDasharray !== undefined,
    );
    expect(dashed).toHaveLength(0);
  });

  it('renders dashed inner ring when testnet is true', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <ChainLogo chainId={11155111n} testnet name="Sepolia" />,
      );
    });
    const dashed = tree.root.findAll(
      (n) => n.props?.strokeDasharray === '2.5 2.5',
    );
    expect(dashed).toHaveLength(1);
  });

  it('renders fallback monogram for unknown future chain without throwing', () => {
    expect(() => {
      act(() => {
        renderer.create(<ChainLogo chainId={999999n} name="Linea" />);
      });
    }).not.toThrow();
  });

  it('renders AssetAvatar with corner ChainLogo', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <AssetAvatar
          chainId={42161n}
          testnet={false}
          chainName="Arbitrum One"
        />,
      );
    });
    const logos = tree.root.findAllByType(ChainLogo);
    expect(logos).toHaveLength(1);
    expect(logos[0]?.props.size).toBe(20);
  });
});
