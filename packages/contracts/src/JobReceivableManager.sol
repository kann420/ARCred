// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IAgentRegistryAdapter} from "./interfaces/IAgentRegistryAdapter.sol";
import {ICreditVault} from "./interfaces/ICreditVault.sol";
import {IERC20} from "./interfaces/IERC20.sol";
import {IJobReceivableManager} from "./interfaces/IJobReceivableManager.sol";
import {SafeTransferLib} from "./libraries/SafeTransferLib.sol";
import {Owned} from "./utils/Owned.sol";
import {ReentrancyGuard} from "./utils/ReentrancyGuard.sol";

contract JobReceivableManager is IJobReceivableManager, Owned, ReentrancyGuard {
    using SafeTransferLib for IERC20;

    IAgentRegistryAdapter public immutable agentRegistry;

    mapping(address => bool) public approvedEscrows;
    mapping(address => bool) public creditVaults;

    mapping(bytes32 => Receivable) private _receivables;

    event EscrowApprovalUpdated(address indexed escrow, bool approved);
    event CreditVaultApprovalUpdated(address indexed vault, bool approved);
    event ReceivableEscrowed(
        bytes32 indexed jobId,
        address indexed payer,
        address indexed agent,
        address token,
        address escrow,
        uint256 escrowedAmount
    );
    event ReceivableApproved(
        bytes32 indexed jobId,
        address indexed payer,
        address indexed agent,
        address token,
        uint256 approvedAmount,
        address escrow
    );
    event ReceivableCancelled(bytes32 indexed jobId);
    event ReceivableFinanced(
        bytes32 indexed jobId,
        address indexed vault,
        address indexed borrower,
        uint256 principal,
        uint256 fee,
        uint64 dueAt
    );
    event ReceivableSettled(
        bytes32 indexed jobId,
        address indexed vault,
        uint256 settlementAmount,
        uint256 vaultPayment,
        uint256 agentPayout
    );
    event ReceivableDefaulted(bytes32 indexed jobId, address indexed vault, uint256 principal, uint256 fee);

    error AgentNotRegistered(address agent);
    error EscrowNotApproved(address escrow);
    error CreditVaultNotApproved(address vault);
    error EscrowMismatch(address expected, address actual);
    error VaultMismatch(address expected, address actual);
    error ReceivableAlreadyRegistered(bytes32 jobId);
    error ReceivableNotRegistered(bytes32 jobId);
    error InvalidReceivableStatus(bytes32 jobId, ReceivableStatus status);
    error InvalidReceivableTerms();
    error SettlementAmountMismatch(uint256 expected, uint256 actual);
    error RepaymentExceedsReceivable(uint256 repaymentDue, uint256 approvedAmount);
    error NotPastDue(bytes32 jobId, uint64 dueAt);

    constructor(address initialOwner, IAgentRegistryAdapter agentRegistry_) Owned(initialOwner) {
        if (address(agentRegistry_) == address(0)) {
            revert ZeroAddress();
        }
        agentRegistry = agentRegistry_;
    }

    function setApprovedEscrow(address escrow, bool approved) external onlyOwner {
        if (escrow == address(0)) {
            revert ZeroAddress();
        }
        approvedEscrows[escrow] = approved;
        emit EscrowApprovalUpdated(escrow, approved);
    }

    function setCreditVault(address vault, bool approved) external onlyOwner {
        if (vault == address(0)) {
            revert ZeroAddress();
        }
        creditVaults[vault] = approved;
        emit CreditVaultApprovalUpdated(vault, approved);
    }

    function getReceivable(bytes32 jobId) external view override returns (Receivable memory) {
        return _receivables[jobId];
    }

    function registerEscrowedReceivable(
        bytes32 jobId,
        address payer,
        address agent,
        address token,
        uint256 escrowedAmount,
        address escrow
    ) external override {
        if (!approvedEscrows[msg.sender]) {
            revert EscrowNotApproved(msg.sender);
        }
        if (escrow != msg.sender) {
            revert EscrowMismatch(msg.sender, escrow);
        }
        _validateNewReceivable(jobId, payer, agent, token, escrowedAmount);

        Receivable storage receivable = _receivables[jobId];
        if (receivable.status != ReceivableStatus.Unregistered) {
            revert ReceivableAlreadyRegistered(jobId);
        }

        _receivables[jobId] = Receivable({
            jobId: jobId,
            payer: payer,
            agent: agent,
            token: token,
            escrow: escrow,
            vault: address(0),
            escrowedAmount: escrowedAmount,
            approvedAmount: 0,
            principal: 0,
            fee: 0,
            registeredAt: uint64(block.timestamp),
            financedAt: 0,
            dueAt: 0,
            status: ReceivableStatus.Escrowed
        });

        emit ReceivableEscrowed(jobId, payer, agent, token, escrow, escrowedAmount);
    }

    function approveEscrowedReceivable(bytes32 jobId, uint256 approvedAmount) external override {
        Receivable storage receivable = _loadReceivable(jobId);
        if (receivable.status != ReceivableStatus.Escrowed) {
            revert InvalidReceivableStatus(jobId, receivable.status);
        }
        if (msg.sender != receivable.escrow) {
            revert EscrowMismatch(receivable.escrow, msg.sender);
        }
        if (approvedAmount == 0 || approvedAmount > receivable.escrowedAmount) {
            revert InvalidReceivableTerms();
        }

        receivable.approvedAmount = approvedAmount;
        receivable.status = ReceivableStatus.Approved;

        emit ReceivableApproved(
            jobId, receivable.payer, receivable.agent, receivable.token, approvedAmount, receivable.escrow
        );
    }

    function cancelEscrowedReceivable(bytes32 jobId) external override {
        Receivable storage receivable = _loadReceivable(jobId);
        if (receivable.status != ReceivableStatus.Escrowed) {
            revert InvalidReceivableStatus(jobId, receivable.status);
        }
        if (msg.sender != receivable.escrow) {
            revert EscrowMismatch(receivable.escrow, msg.sender);
        }

        receivable.status = ReceivableStatus.Cancelled;
        emit ReceivableCancelled(jobId);
    }

    function registerApprovedReceivable(
        bytes32 jobId,
        address payer,
        address agent,
        address token,
        uint256 approvedAmount
    ) external override {
        if (msg.sender != payer) {
            revert InvalidReceivableTerms();
        }
        _validateNewReceivable(jobId, payer, agent, token, approvedAmount);

        Receivable storage receivable = _receivables[jobId];
        if (receivable.status != ReceivableStatus.Unregistered) {
            revert ReceivableAlreadyRegistered(jobId);
        }

        _receivables[jobId] = Receivable({
            jobId: jobId,
            payer: payer,
            agent: agent,
            token: token,
            escrow: address(0),
            vault: address(0),
            escrowedAmount: 0,
            approvedAmount: approvedAmount,
            principal: 0,
            fee: 0,
            registeredAt: uint64(block.timestamp),
            financedAt: 0,
            dueAt: 0,
            status: ReceivableStatus.Approved
        });

        emit ReceivableApproved(jobId, payer, agent, token, approvedAmount, address(0));
    }

    function markFinanced(bytes32 jobId, address vault, address borrower, uint256 principal, uint256 fee, uint64 dueAt)
        external
        override
    {
        if (!creditVaults[msg.sender]) {
            revert CreditVaultNotApproved(msg.sender);
        }
        if (vault != msg.sender) {
            revert VaultMismatch(msg.sender, vault);
        }
        if (borrower == address(0) || principal == 0 || dueAt <= block.timestamp) {
            revert InvalidReceivableTerms();
        }

        Receivable storage receivable = _loadReceivable(jobId);
        if (receivable.status != ReceivableStatus.Approved) {
            revert InvalidReceivableStatus(jobId, receivable.status);
        }
        if (!agentRegistry.isRegisteredAgent(receivable.agent)) {
            revert AgentNotRegistered(receivable.agent);
        }

        uint256 repaymentDue = principal + fee;
        if (repaymentDue > receivable.approvedAmount) {
            revert RepaymentExceedsReceivable(repaymentDue, receivable.approvedAmount);
        }

        receivable.vault = vault;
        receivable.principal = principal;
        receivable.fee = fee;
        receivable.financedAt = uint64(block.timestamp);
        receivable.dueAt = dueAt;
        receivable.status = ReceivableStatus.Financed;

        emit ReceivableFinanced(jobId, vault, borrower, principal, fee, dueAt);
    }

    function settleEscrowedReceivable(bytes32 jobId, uint256 settlementAmount) external override nonReentrant {
        Receivable storage receivable = _loadReceivable(jobId);
        if (msg.sender != receivable.escrow) {
            revert EscrowMismatch(receivable.escrow, msg.sender);
        }

        _settle(receivable, settlementAmount);
    }

    function settleApprovedReceivable(bytes32 jobId) external override nonReentrant {
        Receivable storage receivable = _loadReceivable(jobId);
        if (receivable.escrow != address(0) || msg.sender != receivable.payer) {
            revert InvalidReceivableTerms();
        }

        uint256 settlementAmount = receivable.approvedAmount;
        IERC20(receivable.token).safeTransferFrom(msg.sender, address(this), settlementAmount);
        _settle(receivable, settlementAmount);
    }

    function markDefaulted(bytes32 jobId) external override {
        if (!creditVaults[msg.sender]) {
            revert CreditVaultNotApproved(msg.sender);
        }

        Receivable storage receivable = _loadReceivable(jobId);
        if (receivable.status != ReceivableStatus.Financed) {
            revert InvalidReceivableStatus(jobId, receivable.status);
        }
        if (msg.sender != receivable.vault) {
            revert VaultMismatch(receivable.vault, msg.sender);
        }
        if (block.timestamp <= receivable.dueAt) {
            revert NotPastDue(jobId, receivable.dueAt);
        }

        receivable.status = ReceivableStatus.Defaulted;
        emit ReceivableDefaulted(jobId, receivable.vault, receivable.principal, receivable.fee);
    }

    function _settle(Receivable storage receivable, uint256 settlementAmount) private {
        bytes32 jobId = receivable.jobId;
        ReceivableStatus status = receivable.status;

        if (
            status != ReceivableStatus.Approved && status != ReceivableStatus.Financed
                && status != ReceivableStatus.Defaulted
        ) {
            revert InvalidReceivableStatus(jobId, status);
        }
        if (settlementAmount != receivable.approvedAmount) {
            revert SettlementAmountMismatch(receivable.approvedAmount, settlementAmount);
        }

        uint256 vaultPayment;
        uint256 agentPayout;
        address vault = receivable.vault;

        receivable.status = ReceivableStatus.Settled;

        if (status == ReceivableStatus.Approved) {
            agentPayout = settlementAmount;
            IERC20(receivable.token).safeTransfer(receivable.agent, agentPayout);
        } else {
            vaultPayment = receivable.principal + receivable.fee;
            agentPayout = settlementAmount - vaultPayment;

            IERC20(receivable.token).safeTransfer(vault, vaultPayment);
            ICreditVault(vault).recordRepayment(jobId, vaultPayment);

            if (agentPayout != 0) {
                IERC20(receivable.token).safeTransfer(receivable.agent, agentPayout);
            }
        }

        emit ReceivableSettled(jobId, vault, settlementAmount, vaultPayment, agentPayout);
    }

    function _validateNewReceivable(bytes32 jobId, address payer, address agent, address token, uint256 amount)
        private
        view
    {
        if (jobId == bytes32(0) || payer == address(0) || agent == address(0) || token == address(0) || amount == 0) {
            revert InvalidReceivableTerms();
        }
        if (!agentRegistry.isRegisteredAgent(agent)) {
            revert AgentNotRegistered(agent);
        }
    }

    function _loadReceivable(bytes32 jobId) private view returns (Receivable storage receivable) {
        receivable = _receivables[jobId];
        if (receivable.status == ReceivableStatus.Unregistered) {
            revert ReceivableNotRegistered(jobId);
        }
    }
}
