#include "GridironPracticeGameMode.h"

#include "Core/FieldLayout.h"
#include "Engine/DirectionalLight.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/Character.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "Gridiron27Log.h"
#include "GridironBall.h"
#include "GridironField.h"
#include "GridironPlayer.h"
#include "GridironPlayerController.h"
#include "GridironPracticeHUD.h"
#include "GridironStadiumLight.h"
#include "Misc/PackageName.h"

namespace
{
	// Own 25, facing downfield. Slightly above the turf so that a pawn of any height is clear of it.
	FTransform DrillStart()
	{
		return FTransform(FRotator::ZeroRotator, FVector(-25 * Gridiron::Yard, 0, 110));
	}
}

AGridironPracticeGameMode::AGridironPracticeGameMode()
{
	PlayerControllerClass = AGridironPlayerController::StaticClass();
	DefaultPawnClass = AGridironPlayer::StaticClass();
	HUDClass = AGridironPracticeHUD::StaticClass();
	PreferredPawnClasses.Add(FSoftClassPath(TEXT("/Game/Blueprints/SandboxCharacter_CMC.SandboxCharacter_CMC_C")));
	PreferredPawnClasses.Add(FSoftClassPath(TEXT("/Game/Blueprints/CBP_SandboxCharacter.CBP_SandboxCharacter_C")));
}

UClass* AGridironPracticeGameMode::GetDefaultPawnClassForController_Implementation(AController* InController)
{
	for (const FSoftClassPath& Path : PreferredPawnClasses)
	{
		// Check first: loading a missing class logs an error.
		if (!FPackageName::DoesPackageExist(Path.GetLongPackageName()))
		{
			continue;
		}
		UClass* PawnClass = Path.TryLoadClass<APawn>();
		if (PawnClass && PawnClass->IsChildOf(ACharacter::StaticClass()))
		{
			UE_LOG(LogGridiron, Log, TEXT("Using player %s"), *Path.ToString());
			return PawnClass;
		}
		UE_LOG(LogGridiron, Warning, TEXT("%s is not a Character and was skipped"), *Path.ToString());
	}
	UE_LOG(LogGridiron, Log, TEXT("Game Animation Sample character not found; using the placeholder player"));
	return Super::GetDefaultPawnClassForController_Implementation(InController);
}

void AGridironPracticeGameMode::PrepareLevel()
{
	UWorld* World = GetWorld();
	// Field or lights already placed in the level are kept.
	if (!TActorIterator<AGridironField>(World))
	{
		World->SpawnActor<AGridironField>();
	}
	if (!TActorIterator<ADirectionalLight>(World) && !TActorIterator<AGridironStadiumLight>(World))
	{
		World->SpawnActor<AGridironStadiumLight>();
	}
	if (!Ball)
	{
		Ball = World->SpawnActor<AGridironBall>();
	}
}

void AGridironPracticeGameMode::RestartPlayer(AController* NewPlayer)
{
	PrepareLevel(); // the ground has to exist before the player does
	RestartPlayerAtTransform(NewPlayer, DrillStart());

	if (AGridironPlayerController* Player = Cast<AGridironPlayerController>(NewPlayer))
	{
		Player->SetBall(Ball);
		if (Ball)
		{
			Ball->PickUp(Player->GetPawn());
		}
	}
}

void AGridironPracticeGameMode::ResetDrill(AGridironPlayerController* Player)
{
	APawn* Runner = Player ? Player->GetPawn() : nullptr;
	if (!Runner)
	{
		return;
	}
	if (ACharacter* Character = Cast<ACharacter>(Runner))
	{
		Character->GetCharacterMovement()->StopMovementImmediately();
	}
	const FTransform Start = DrillStart();
	Runner->TeleportTo(Start.GetLocation(), Start.Rotator());
	if (Ball)
	{
		Ball->PickUp(Runner);
	}
	Player->CutCamera();
}
