// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {AgentRegistryAdapter} from "../../src/AgentRegistryAdapter.sol";
import {CreditVault} from "../../src/CreditVault.sol";
import {JobReceivableManager} from "../../src/JobReceivableManager.sol";
import {MockERC8183JobEscrow} from "../../src/MockERC8183JobEscrow.sol";
import {MockUSDC} from "../../src/MockUSDC.sol";
import {ICreditVault} from "../../src/interfaces/ICreditVault.sol";
import {RiskReportVerifier} from "../../src/RiskReportVerifier.sol";
import {IRiskReportVerifier} from "../../src/interfaces/IRiskReportVerifier.sol";

interface ArCredVm {
    struct Wallet {
        address addr;
        uint256 publicKeyX;
        uint256 publicKeyY;
        uint256 privateKey;
    }

    function createWallet(string calldata walletLabel) external returns (Wallet memory wallet);
    function expectRevert() external;
    function prank(address msgSender) external;
    function sign(uint256 privateKey, bytes32 digest) external returns (uint8 v, bytes32 r, bytes32 s);
    function startPrank(address msgSender) external;
    function stopPrank() external;
    function warp(uint256 timestamp) external;
}

contract ArCredMvpCreditVaultTest {
    ArCredVm private constant vm = ArCredVm(address(uint160(uint256(keccak256("hevm cheat code")))));

    uint256 private constant USDC = 1e6;
    uint256 private constant TEST_TIMESTAMP = 1_720_000_000;
    uint256 private constant RECEIVABLE_AMOUNT = 100 * USDC;
    uint256 private constant ADVANCE_AMOUNT = 80 * USDC;
    uint256 private constant FEE_AMOUNT = 2 * USDC;
    uint256 private constant LENDER_DEPOSIT = 1_000 * USDC;

    MockUSDC private usdc;
    AgentRegistryAdapter private registry;
    JobReceivableManager private receivables;
    RiskReportVerifier private verifier;
    CreditVault private vault;
    MockERC8183JobEscrow private escrow;

    ArCredVm.Wallet private signer;
    ArCredVm.Wallet private wrongSigner;

    address private lender = address(0x1001);
    address private payer = address(0x2002);
    address private agent = address(0x3003);

    function setUp() public {
        vm.warp(TEST_TIMESTAMP);
        signer = vm.createWallet("arcred-risk-signer");
        wrongSigner = vm.createWallet("arcred-wrong-risk-signer");

        usdc = new MockUSDC(address(this));
        registry = new AgentRegistryAdapter(address(this));
        receivables = new JobReceivableManager(address(this), registry);
        verifier = new RiskReportVerifier(address(this), signer.addr);
        vault = new CreditVault(address(this), usdc, receivables, verifier);
        escrow = new MockERC8183JobEscrow(receivables);

        receivables.setCreditVault(address(vault), true);
        receivables.setApprovedEscrow(address(escrow), true);
        registry.registerAgentFor(agent, keccak256("agent.arc/atlas-042"), "ipfs://agent");

        usdc.mint(lender, 5_000 * USDC);
        usdc.mint(payer, 5_000 * USDC);
    }

    function testSuccessfulBorrowAndApprovedReceivableSettlementPaysVaultThenAgent() public {
        bytes32 jobId = _registerApprovedReceivable("payer-settlement", RECEIVABLE_AMOUNT);
        _deposit(LENDER_DEPOSIT);

        IRiskReportVerifier.RiskReport memory report =
            _report(jobId, RECEIVABLE_AMOUNT, ADVANCE_AMOUNT, FEE_AMOUNT, _nonce("payer-settlement"));

        uint256 vaultBalanceBeforeBorrow = usdc.balanceOf(address(vault));
        uint256 agentBalanceBeforeBorrow = usdc.balanceOf(agent);
        bytes memory signature = _sign(report, signer);

        vm.startPrank(agent);
        vault.financeReceivable(report, signature);
        vm.stopPrank();

        _assertEq(usdc.balanceOf(agent), agentBalanceBeforeBorrow + ADVANCE_AMOUNT, "agent advance");
        _assertEq(usdc.balanceOf(address(vault)), vaultBalanceBeforeBorrow - ADVANCE_AMOUNT, "vault after advance");

        uint256 vaultBalanceBeforeSettlement = usdc.balanceOf(address(vault));
        uint256 agentBalanceBeforeSettlement = usdc.balanceOf(agent);

        vm.startPrank(payer);
        usdc.approve(address(receivables), RECEIVABLE_AMOUNT);
        receivables.settleApprovedReceivable(jobId);
        vm.stopPrank();

        _assertEq(
            usdc.balanceOf(address(vault)),
            vaultBalanceBeforeSettlement + ADVANCE_AMOUNT + FEE_AMOUNT,
            "vault principal plus fee"
        );
        _assertEq(
            usdc.balanceOf(agent),
            agentBalanceBeforeSettlement + RECEIVABLE_AMOUNT - ADVANCE_AMOUNT - FEE_AMOUNT,
            "agent surplus"
        );
        _assertEq(uint256(_loanStatus(jobId)), uint256(ICreditVault.LoanStatus.Repaid), "loan repaid");
        _assertEq(vault.totalPrincipalOutstanding(), 0, "no outstanding principal");
    }

    function testEscrowSettlementPaysVaultBeforeAgent() public {
        bytes32 jobId = _prepareEscrowedApprovedJob("escrow-vault-priority", RECEIVABLE_AMOUNT);
        _deposit(LENDER_DEPOSIT);

        IRiskReportVerifier.RiskReport memory report =
            _report(jobId, RECEIVABLE_AMOUNT, ADVANCE_AMOUNT, FEE_AMOUNT, _nonce("escrow-vault-priority"));
        bytes memory signature = _sign(report, signer);

        vm.startPrank(agent);
        vault.financeReceivable(report, signature);
        vm.stopPrank();

        uint256 vaultBalanceBeforeSettlement = usdc.balanceOf(address(vault));
        uint256 agentBalanceBeforeSettlement = usdc.balanceOf(agent);

        vm.prank(payer);
        escrow.settleJob(jobId);

        _assertEq(
            usdc.balanceOf(address(vault)),
            vaultBalanceBeforeSettlement + ADVANCE_AMOUNT + FEE_AMOUNT,
            "vault paid first"
        );
        _assertEq(
            usdc.balanceOf(agent),
            agentBalanceBeforeSettlement + RECEIVABLE_AMOUNT - ADVANCE_AMOUNT - FEE_AMOUNT,
            "agent receives remainder"
        );
        _assertEq(uint256(_loanStatus(jobId)), uint256(ICreditVault.LoanStatus.Repaid), "loan repaid");
    }

    function testInvalidSignatureRejectedWhenReportIsTampered() public {
        bytes32 jobId = _registerApprovedReceivable("tampered-signature", RECEIVABLE_AMOUNT);
        _deposit(LENDER_DEPOSIT);

        IRiskReportVerifier.RiskReport memory report =
            _report(jobId, RECEIVABLE_AMOUNT, ADVANCE_AMOUNT, FEE_AMOUNT, _nonce("tampered-signature"));
        bytes memory signature = _sign(report, signer);
        report.fee = FEE_AMOUNT + 1;

        vm.startPrank(agent);
        vm.expectRevert();
        vault.financeReceivable(report, signature);
        vm.stopPrank();
    }

    function testExpiredReportRejected() public {
        bytes32 jobId = _registerApprovedReceivable("expired-report", RECEIVABLE_AMOUNT);
        _deposit(LENDER_DEPOSIT);

        IRiskReportVerifier.RiskReport memory report =
            _report(jobId, RECEIVABLE_AMOUNT, ADVANCE_AMOUNT, FEE_AMOUNT, _nonce("expired-report"));
        report.expiresAt = uint64(block.timestamp - 1);
        bytes memory signature = _sign(report, signer);

        vm.startPrank(agent);
        vm.expectRevert();
        vault.financeReceivable(report, signature);
        vm.stopPrank();
    }

    function testReplayedNonceAcrossDifferentReceivablesRejected() public {
        bytes32 firstJobId = _registerApprovedReceivable("nonce-replay-first", RECEIVABLE_AMOUNT);
        bytes32 secondJobId = _registerApprovedReceivable("nonce-replay-second", RECEIVABLE_AMOUNT);
        bytes32 nonce = _nonce("shared-nonce");
        _deposit(LENDER_DEPOSIT);

        IRiskReportVerifier.RiskReport memory firstReport =
            _report(firstJobId, RECEIVABLE_AMOUNT, ADVANCE_AMOUNT, FEE_AMOUNT, nonce);
        bytes memory firstSignature = _sign(firstReport, signer);
        vm.startPrank(agent);
        vault.financeReceivable(firstReport, firstSignature);
        vm.stopPrank();

        IRiskReportVerifier.RiskReport memory secondReport =
            _report(secondJobId, RECEIVABLE_AMOUNT, ADVANCE_AMOUNT, FEE_AMOUNT, nonce);
        bytes memory secondSignature = _sign(secondReport, signer);

        vm.startPrank(agent);
        vm.expectRevert();
        vault.financeReceivable(secondReport, secondSignature);
        vm.stopPrank();
    }

    function testPrincipalPlusFeeAboveApprovedReceivableRejected() public {
        bytes32 jobId = _registerApprovedReceivable("over-approved", RECEIVABLE_AMOUNT);
        _deposit(LENDER_DEPOSIT);

        IRiskReportVerifier.RiskReport memory report =
            _report(jobId, RECEIVABLE_AMOUNT, 99 * USDC, 2 * USDC, _nonce("over-approved"));
        bytes memory signature = _sign(report, signer);

        vm.startPrank(agent);
        vm.expectRevert();
        vault.financeReceivable(report, signature);
        vm.stopPrank();
    }

    function testOverLtvRejected() public {
        bytes32 jobId = _registerApprovedReceivable("over-ltv", RECEIVABLE_AMOUNT);
        _deposit(LENDER_DEPOSIT);

        IRiskReportVerifier.RiskReport memory report =
            _report(jobId, RECEIVABLE_AMOUNT, 81 * USDC, 1 * USDC, _nonce("over-ltv"));
        report.maxLtvBps = 8000;
        bytes memory signature = _sign(report, signer);

        vm.startPrank(agent);
        vm.expectRevert();
        vault.financeReceivable(report, signature);
        vm.stopPrank();
    }

    function testDoubleFinancingRejected() public {
        bytes32 jobId = _registerApprovedReceivable("double-financing", RECEIVABLE_AMOUNT);
        _deposit(LENDER_DEPOSIT);

        IRiskReportVerifier.RiskReport memory firstReport =
            _report(jobId, RECEIVABLE_AMOUNT, ADVANCE_AMOUNT, FEE_AMOUNT, _nonce("double-first"));
        bytes memory firstSignature = _sign(firstReport, signer);
        vm.startPrank(agent);
        vault.financeReceivable(firstReport, firstSignature);
        vm.stopPrank();

        IRiskReportVerifier.RiskReport memory secondReport =
            _report(jobId, RECEIVABLE_AMOUNT, 70 * USDC, 1 * USDC, _nonce("double-second"));
        bytes memory secondSignature = _sign(secondReport, signer);

        vm.startPrank(agent);
        vm.expectRevert();
        vault.financeReceivable(secondReport, secondSignature);
        vm.stopPrank();
    }

    function testInsufficientVaultLiquidityRejected() public {
        bytes32 jobId = _registerApprovedReceivable("insufficient-liquidity", RECEIVABLE_AMOUNT);
        IRiskReportVerifier.RiskReport memory report =
            _report(jobId, RECEIVABLE_AMOUNT, ADVANCE_AMOUNT, FEE_AMOUNT, _nonce("insufficient-liquidity"));
        bytes memory signature = _sign(report, signer);

        vm.startPrank(agent);
        vm.expectRevert();
        vault.financeReceivable(report, signature);
        vm.stopPrank();
    }

    function testWrongRiskSignerRejected() public {
        bytes32 jobId = _registerApprovedReceivable("wrong-signer", RECEIVABLE_AMOUNT);
        _deposit(LENDER_DEPOSIT);

        IRiskReportVerifier.RiskReport memory report =
            _report(jobId, RECEIVABLE_AMOUNT, ADVANCE_AMOUNT, FEE_AMOUNT, _nonce("wrong-signer"));
        bytes memory signature = _sign(report, wrongSigner);

        vm.startPrank(agent);
        vm.expectRevert();
        vault.financeReceivable(report, signature);
        vm.stopPrank();
    }

    function _registerApprovedReceivable(string memory label, uint256 amount) private returns (bytes32 jobId) {
        jobId = keccak256(bytes(label));
        vm.prank(payer);
        receivables.registerApprovedReceivable(jobId, payer, agent, address(usdc), amount);
    }

    function _prepareEscrowedApprovedJob(string memory label, uint256 amount) private returns (bytes32 jobId) {
        jobId = keccak256(bytes(label));

        vm.startPrank(payer);
        usdc.approve(address(escrow), amount);
        escrow.createAndFundJob(jobId, agent, usdc, amount);
        escrow.approveJob(jobId);
        vm.stopPrank();
    }

    function _deposit(uint256 amount) private {
        vm.startPrank(lender);
        usdc.approve(address(vault), amount);
        vault.deposit(amount);
        vm.stopPrank();
    }

    function _report(
        bytes32 jobId,
        uint256 receivableAmount,
        uint256 principal,
        uint256 fee,
        bytes32 nonce
    ) private view returns (IRiskReportVerifier.RiskReport memory) {
        return IRiskReportVerifier.RiskReport({
            signer: signer.addr,
            agent: agent,
            borrower: agent,
            jobId: jobId,
            token: address(usdc),
            receivableAmount: receivableAmount,
            principal: principal,
            fee: fee,
            maxLtvBps: 8000,
            duration: 7 days,
            expiresAt: uint64(block.timestamp + 1 days),
            nonce: nonce
        });
    }

    function _sign(IRiskReportVerifier.RiskReport memory report, ArCredVm.Wallet memory wallet)
        private
        returns (bytes memory)
    {
        bytes32 digest = verifier.hashRiskReport(report);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(wallet.privateKey, digest);
        return abi.encodePacked(r, s, v);
    }

    function _loanStatus(bytes32 jobId) private view returns (ICreditVault.LoanStatus) {
        ICreditVault.Loan memory loan = vault.getLoan(jobId);
        return loan.status;
    }

    function _nonce(string memory value) private pure returns (bytes32) {
        return keccak256(bytes(value));
    }

    function _assertEq(uint256 actual, uint256 expected, string memory label) private pure {
        require(actual == expected, label);
    }
}
