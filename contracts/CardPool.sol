// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title CardPool - no-collateral, agent-repaid credit cards (WalletCard)
/// @notice One verified human (Self humanId) = one card. Any number of wallets can be
///         linked to that card, so a new wallet brings the same card and the same debt.
contract CardPool is AccessControl, ReentrancyGuard {
    using SafeERC20 for IERC20;

    bytes32 public constant SERVICE_ROLE = keccak256("SERVICE_ROLE");

    IERC20 public immutable token; // USD₮ (6 decimals)
    uint256 public immutable startLimit;

    struct Card {
        bytes32 humanId;
        address holder; // primary wallet
        uint256 limit;
        uint256 owed;
        bool frozen;
        uint64 openedAt;
        uint32 onTimeRepayments;
    }

    uint256 public cardCount;
    mapping(uint256 => Card) public cards; // cardId => Card (ids start at 1)
    mapping(bytes32 => uint256) public cardOfHuman; // humanId => cardId
    mapping(address => uint256) public cardOfWallet; // linked wallet => cardId
    mapping(uint256 => mapping(address => bool)) public isSpender; // cardId => agent/wallet allowed to spend

    mapping(address => uint256) public deposited; // backer => principal
    uint256 public totalOwed; // credit currently drawn by all cards
    mapping(uint256 => uint256) public totalRepaid; // cardId => lifetime repayments

    event Deposited(address indexed backer, uint256 amount);
    event Withdrawn(address indexed backer, uint256 amount);
    event CardOpened(uint256 indexed cardId, bytes32 indexed humanId, address holder, uint256 limit);
    event WalletLinked(uint256 indexed cardId, address wallet);
    event SpenderSet(uint256 indexed cardId, address spender, bool allowed);
    event Paid(uint256 indexed cardId, address indexed merchant, address indexed spender, uint256 amount, bytes32 ref);
    event Repaid(uint256 indexed cardId, address indexed payer, uint256 amount, uint256 owedAfter);
    event Frozen(uint256 indexed cardId, string reason);
    event Unfrozen(uint256 indexed cardId);
    event Reissued(uint256 indexed cardId);
    event LimitChanged(uint256 indexed cardId, uint256 oldLimit, uint256 newLimit);

    error NoCard();
    error CardFrozen();
    error OverLimit();
    error PoolEmpty();
    error NotSpender();
    error BadAmount();
    error NotEnoughIdle();

    constructor(IERC20 token_, uint256 startLimit_, address admin, address service) {
        token = token_;
        startLimit = startLimit_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(SERVICE_ROLE, service);
    }

    // ---------------------------------------------------------------- backer (F5)

    function deposit(uint256 amount) external nonReentrant {
        if (amount == 0) revert BadAmount();
        token.safeTransferFrom(msg.sender, address(this), amount);
        deposited[msg.sender] += amount;
        emit Deposited(msg.sender, amount);
    }

    /// @notice Withdraw only unused funds: idle balance must stay >= nothing borrowed against it.
    function withdraw(uint256 amount) external nonReentrant {
        if (amount == 0 || amount > deposited[msg.sender]) revert BadAmount();
        if (amount > idle()) revert NotEnoughIdle();
        deposited[msg.sender] -= amount;
        token.safeTransfer(msg.sender, amount);
        emit Withdrawn(msg.sender, amount);
    }

    /// @notice Pool cash not currently lent out (F12: open credit is always backed by cash already paid out).
    function idle() public view returns (uint256) {
        return token.balanceOf(address(this));
    }

    // ---------------------------------------------------------------- cards (F6)

    /// @notice Called by the WalletCard service after a Self Agent ID check.
    ///         If the human already has a card, the wallet is linked to that same card.
    function openCard(bytes32 humanId, address wallet, address agent)
        external
        onlyRole(SERVICE_ROLE)
        returns (uint256 cardId)
    {
        cardId = cardOfHuman[humanId];
        if (cardId == 0) {
            cardId = ++cardCount;
            cards[cardId] = Card({
                humanId: humanId,
                holder: wallet,
                limit: startLimit,
                owed: 0,
                frozen: false,
                openedAt: uint64(block.timestamp),
                onTimeRepayments: 0
            });
            cardOfHuman[humanId] = cardId;
            emit CardOpened(cardId, humanId, wallet, startLimit);
        }
        if (cardOfWallet[wallet] == 0) {
            cardOfWallet[wallet] = cardId;
            isSpender[cardId][wallet] = true;
            emit WalletLinked(cardId, wallet);
            emit SpenderSet(cardId, wallet, true);
        }
        if (agent != address(0) && !isSpender[cardId][agent]) {
            isSpender[cardId][agent] = true;
            emit SpenderSet(cardId, agent, true);
        }
    }

    /// @notice A linked wallet can add or remove its own spending agents.
    function setSpender(address spender, bool allowed) external {
        uint256 cardId = cardOfWallet[msg.sender];
        if (cardId == 0) revert NoCard();
        isSpender[cardId][spender] = allowed;
        emit SpenderSet(cardId, spender, allowed);
    }

    // ---------------------------------------------------------------- spend (F7)

    /// @notice Pool pays the merchant now; the card owes the amount.
    ///         Only a linked wallet or an approved agent of the card may call this.
    function pay(uint256 cardId, address merchant, uint256 amount, bytes32 ref) external nonReentrant {
        if (!isSpender[cardId][msg.sender]) revert NotSpender();
        _pay(cardId, merchant, amount, ref);
    }

    /// @notice Card checkout: the WalletCard service pays after verifying card number/CVV and
    ///         the security agent approved. The card's own limit/freeze rules still apply here.
    function payFor(uint256 cardId, address merchant, uint256 amount, bytes32 ref)
        external
        nonReentrant
        onlyRole(SERVICE_ROLE)
    {
        _pay(cardId, merchant, amount, ref);
    }

    function _pay(uint256 cardId, address merchant, uint256 amount, bytes32 ref) internal {
        Card storage c = cards[cardId];
        if (c.openedAt == 0) revert NoCard();
        if (c.frozen) revert CardFrozen();
        if (amount == 0) revert BadAmount();
        if (c.owed + amount > c.limit) revert OverLimit();
        if (amount > idle()) revert PoolEmpty();
        c.owed += amount;
        totalOwed += amount;
        token.safeTransfer(merchant, amount);
        emit Paid(cardId, merchant, msg.sender, amount, ref);
    }

    /// @notice New card details were issued off-chain after suspected fraud.
    function reissue(uint256 cardId) external onlyRole(SERVICE_ROLE) {
        if (cards[cardId].openedAt == 0) revert NoCard();
        emit Reissued(cardId);
    }

    // ---------------------------------------------------------------- repay (F8)

    /// @notice Pull-style repayment (caller must have approved this contract).
    ///         Anyone may repay any card - the Altana session wallet calls this.
    function repay(uint256 cardId, uint256 amount) external nonReentrant {
        Card storage c = cards[cardId];
        if (c.openedAt == 0) revert NoCard();
        if (amount == 0 || amount > c.owed) revert BadAmount();
        token.safeTransferFrom(msg.sender, address(this), amount);
        c.owed -= amount;
        totalOwed -= amount;
        totalRepaid[cardId] += amount;
        emit Repaid(cardId, msg.sender, amount, c.owed);
    }

    // ---------------------------------------------------------------- service (F9, F10)

    function freeze(uint256 cardId, string calldata reason) external onlyRole(SERVICE_ROLE) {
        if (cards[cardId].openedAt == 0) revert NoCard();
        cards[cardId].frozen = true;
        emit Frozen(cardId, reason);
    }

    function unfreeze(uint256 cardId) external onlyRole(SERVICE_ROLE) {
        if (cards[cardId].openedAt == 0) revert NoCard();
        cards[cardId].frozen = false;
        emit Unfrozen(cardId);
    }

    function setLimit(uint256 cardId, uint256 newLimit) external onlyRole(SERVICE_ROLE) {
        Card storage c = cards[cardId];
        if (c.openedAt == 0) revert NoCard();
        emit LimitChanged(cardId, c.limit, newLimit);
        c.limit = newLimit;
    }

    function recordOnTime(uint256 cardId) external onlyRole(SERVICE_ROLE) {
        cards[cardId].onTimeRepayments += 1;
    }

    // ---------------------------------------------------------------- views

    function available(uint256 cardId) external view returns (uint256) {
        Card storage c = cards[cardId];
        if (c.frozen || c.owed >= c.limit) return 0;
        uint256 a = c.limit - c.owed;
        uint256 i = idle();
        return a < i ? a : i;
    }
}
