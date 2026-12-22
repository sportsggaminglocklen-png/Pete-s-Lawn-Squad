#include "GridironPlaceholder.h"

#include "Components/StaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "GameFramework/Actor.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "UObject/ConstructorHelpers.h"

UStaticMeshComponent* GridironPlaceholder::AddPiece(AActor* Owner, FName Name, USceneComponent* Parent, EShape Shape, const FVector& Location, const FVector& Size)
{
	static ConstructorHelpers::FObjectFinder<UStaticMesh> Cube(TEXT("/Engine/BasicShapes/Cube.Cube"));
	static ConstructorHelpers::FObjectFinder<UStaticMesh> Sphere(TEXT("/Engine/BasicShapes/Sphere.Sphere"));
	static ConstructorHelpers::FObjectFinder<UStaticMesh> Cylinder(TEXT("/Engine/BasicShapes/Cylinder.Cylinder"));

	UStaticMeshComponent* Piece = Owner->CreateDefaultSubobject<UStaticMeshComponent>(Name);
	Piece->SetupAttachment(Parent);
	Piece->SetStaticMesh(Shape == EShape::Cube ? Cube.Object : Shape == EShape::Sphere ? Sphere.Object : Cylinder.Object);
	Piece->SetRelativeLocation(Location);
	Piece->SetRelativeScale3D(Size / 100.0); // the basic shapes are 100 cm across
	Piece->SetCollisionProfileName(TEXT("NoCollision"));
	return Piece;
}

void GridironPlaceholder::Tint(UPrimitiveComponent* Component, const FLinearColor& Color, int32 MaterialIndex)
{
	UMaterialInterface* Base = LoadObject<UMaterialInterface>(nullptr, TEXT("/Engine/BasicShapes/BasicShapeMaterial.BasicShapeMaterial"));
	if (!Component || !Base)
	{
		return;
	}
	UMaterialInstanceDynamic* Material = UMaterialInstanceDynamic::Create(Base, Component);
	Material->SetVectorParameterValue(TEXT("Color"), Color);
	Component->SetMaterial(MaterialIndex, Material);
}
